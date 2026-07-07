# Technical Design: mtg-collection-tracker

## Overview
本機能は、日本語のMagic: The Gatheringプレイヤーが紙媒体で所持しているカードを、セット・言語・Foil/非Foilの版単位でスマートフォンから管理できるようにする。カードのマスターデータはScryfall APIから取得し、端末内に保持することでオフラインでも検索・登録が可能になる。所持データはバックエンドを持たず端末内に完結し、データ消失に備えたエクスポート・インポート機能を提供する。

**Purpose**: 紙のMTGカードコレクションの「何を何枚持っているか」を正確に把握できる状態を、スマートフォン1台で実現する。
**Users**: 本人（日本語のMTGプレイヤー）が、日常的なコレクション確認・新規購入時の登録に利用する。
**Impact**: グリーンフィールドプロジェクトであり、既存システムへの影響はない。React Native（Expo）アプリとして新規構築する。

### Goals
- カードマスターデータ（英語・日本語、全版）をオフラインでも検索・閲覧できる状態にする
- 所持カードをセット・言語・Foil/非Foil単位で正確に登録・編集・削除できる
- 端末紛失・機種変更に備えたバックアップ・リストア手段を提供する
- Scryfall/Wizards of the Coastの利用条件を順守する

### Non-Goals
- カード入力の効率化（スキャン・OCR・バーコード読み取り）は将来スペックで扱う
- デッキ構築・相場/価格管理・カード売買機能は扱わない
- 複数端末間の同期、アカウント・認証機能は扱わない
- 英語・日本語以外の言語版カードの検索・登録は対象外とする

## Boundary Commitments

### This Spec Owns
- Scryfallカードマスターデータ（英語・日本語版）の取得・ローカル永続化・検索
- 所持カードエントリ（版単位・Foil区分単位・数量）のCRUD
- 所持コレクションのローカルバックアップ（エクスポート）・リストア（インポート）
- 非公式ファンコンテンツである旨の表示、カード画像の無改変表示

### Out of Boundary
- スキャン・OCR等による入力効率化（将来スペックが本スペックのCollection Repository/Serviceインターフェースを利用する想定）
- デッキ構築・相場価格データ・カード売買（将来スペック）
- 複数端末間の同期・ユーザー認証・バックエンドAPI
- 英語・日本語以外の言語版データの取得・保持

### Allowed Dependencies
- Scryfall Bulk Data API（`https://api.scryfall.com/bulk-data`）— カードマスターデータの唯一の外部データソース
- Expo SDK（expo-sqlite, expo-file-system, expo-sharing, expo-document-picker, expo-image）— 端末ランタイム機能
- Drizzle ORM（`drizzle-orm/expo-sqlite`）— ローカルDBアクセス層

### Revalidation Triggers
- `cards`テーブルまたは`collection_entries`テーブルのスキーマ変更（列追加・型変更）
- カード所持エントリの一意性キー（`card_id` + `finish`）の変更
- エクスポート・インポートのファイル形式（JSON/CSVスキーマ）の変更
- Scryfallバルクデータのフィールド仕様変更（`finishes`, `image_uris`, `printed_name`等）
- オフライン動作の前提（マスターデータの端末全件保持）を変更する場合

## Architecture

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    UI[UI Screens]
    CardSearchService[Card Search Service]
    CollectionService[Collection Service]
    BackupService[Backup Service]
    CatalogSyncService[Catalog Sync Service]
    CardRepository[Card Repository]
    CollectionRepository[Collection Repository]
    ScryfallClient[Scryfall Client]
    LocalDB[Local SQLite Database]
    ScryfallAPI[Scryfall Bulk Data API]
    FileSystem[Device File System]

    UI --> CardSearchService
    UI --> CollectionService
    UI --> BackupService
    UI --> CatalogSyncService

    CardSearchService --> CardRepository
    CollectionService --> CollectionRepository
    CollectionService --> CardRepository
    BackupService --> CollectionRepository
    BackupService --> FileSystem
    CatalogSyncService --> ScryfallClient
    CatalogSyncService --> CardRepository

    CardRepository --> LocalDB
    CollectionRepository --> LocalDB
    ScryfallClient --> ScryfallAPI
```

**Architecture Integration**:
- 選定パターン: レイヤードアーキテクチャ（Types → DB → Repository → Service → UI）。フィーチャー単位（catalog/collection/backup）でディレクトリを分割する
- ドメイン境界: カードマスターデータ（catalog）と所持データ（collection）を別テーブル・別リポジトリに分離し、Collection ServiceがCard Repositoryを参照専用（読み取りのみ）で利用する
- 既存パターン: なし（グリーンフィールド）
- 新規コンポーネントの根拠: Catalog Sync Serviceはマスターデータ取得という単一責務のために独立させ、Collection ServiceやCard Search Serviceから同期処理の詳細（バルクファイル形式・フィルタリング）を隠蔽する

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Frontend | React Native (Expo managed workflow), Expo Router | 画面遷移・UI描画 | iOS/Android共通コードベース |
| Local Data | expo-sqlite + drizzle-orm/expo-sqlite | カードマスターデータ・所持データの永続化 | Drizzle Expoアダプタは現時点で`@rc`/`@next`タグ配布。バージョン固定必須（research.md参照） |
| Image Handling | expo-image | カード画像のキャッシュ表示 | `cachePolicy="disk"`を採用（メモリ増大issue回避） |
| ファイルI/O | expo-file-system, expo-sharing, expo-document-picker | エクスポート・インポート | `shareAsync`でiOS/Android共通のシェアシート経由の保存とする |
| 外部データソース | Scryfall Bulk Data API（`all_cards`） | カードマスターデータ取得 | レート制限・12〜24時間の再生成間隔に準拠（research.md参照） |

## File Structure Plan

### Directory Structure
```
app/                              # Expo Router 画面（UI層）
├── _layout.tsx                  # 初回カタログ同期ゲート、非公式コンテンツ通知の常時表示
├── (tabs)/
│   ├── search.tsx                # カード検索・閲覧画面 (Req 1)
│   ├── collection.tsx            # 所持コレクション一覧・検索画面 (Req 3)
│   └── settings.tsx              # マスターデータ更新操作、エクスポート・インポート、非公式表示 (Req 4, 5, 6)
└── card/[id].tsx                 # カード詳細・所持登録/編集画面 (Req 1, 2)

src/
├── db/
│   ├── schema.ts                  # Drizzleスキーマ定義: cards, collectionEntries, syncState
│   ├── client.ts                  # openDatabaseSync + drizzle() + useMigrations 初期化
│   └── migrations/                # drizzle-kit生成のSQLマイグレーション（バンドル同梱）
├── catalog/                       # カードマスターデータドメイン
│   ├── catalogSyncService.ts      # バルクデータ取得・フィルタ・投入のオーケストレーション (Req 6)
│   ├── cardRepository.ts          # cardsテーブルへのクエリ (Req 1)
│   └── types.ts                   # CardPrintingRow, CardSearchQuery, SyncResult
├── collection/                    # 所持データドメイン
│   ├── collectionRepository.ts    # collectionEntriesテーブルへのクエリ (Req 2, 3)
│   ├── collectionService.ts       # バリデーション・登録/編集/削除のオーケストレーション (Req 2)
│   └── types.ts                   # CollectionEntryView, UpsertEntryInput
├── backup/                        # バックアップ・リストアドメイン
│   ├── backupService.ts           # エクスポート・インポートのオーケストレーション (Req 4)
│   └── types.ts                   # ExportPayload, ImportResult
├── scryfall/
│   └── scryfallClient.ts          # Scryfall Bulk Data APIへの薄いfetchラッパー、エラーマッピング
└── shared/
    └── errors.ts                  # 各層で共有する判別可能なエラー型（NetworkError, RateLimitError, ValidationError等）
```

> `app/`配下の画面はいずれも対応するServiceのみに依存し、Repository/DBへは直接アクセスしない（依存方向: Types → DB → Repository → Service → UI）。

## System Flows

### カードマスターデータ初回同期フロー

```mermaid
sequenceDiagram
    participant UI as App起動
    participant Sync as CatalogSyncService
    participant Client as ScryfallClient
    participant Repo as CardRepository
    participant DB as Local SQLite

    UI->>Sync: triggerInitialSync()
    Sync->>Client: fetchBulkDataMetadata()
    Client-->>Sync: all_cards の download_uri, updated_at
    Sync->>Client: streamDownload(download_uri)
    loop JSONL 1行ずつ
        Client-->>Sync: 1件のカード行
        Sync->>Sync: lang が en または ja か判定
        alt 対象言語
            Sync->>Sync: バッチに追加（500〜1000件）
        else 対象外言語
            Sync->>Sync: 破棄
        end
        opt バッチが上限に到達
            Sync->>Repo: upsertMany(batch)
            Repo->>DB: トランザクション内でバッチINSERT
        end
    end
    Sync->>UI: 進捗・完了通知
```

**設計上の判断**: 初回同期完了までカード検索は利用不可とし（6.2）、進捗表示のみ行う。バッチ単位のトランザクションにより、途中失敗時も直前バッチまでのデータは保持される。

### インポート（リストア）フロー

```mermaid
sequenceDiagram
    participant User
    participant UI as Settings画面
    participant Backup as BackupService
    participant Repo as CollectionRepository

    User->>UI: インポート操作を選択
    UI->>User: 既存データが置き換えられる旨の警告と確認
    User->>UI: 確認
    UI->>Backup: importCollection(fileUri)
    Backup->>Backup: ファイル読込・スキーマ検証
    alt 検証成功
        Backup->>Repo: replaceAll(entries)
        Repo-->>Backup: 完了
        Backup-->>UI: ImportResult(success)
    else 検証失敗（不正な形式・破損）
        Backup-->>UI: ImportResult(error)
        UI->>User: エラー表示、既存データは変更なし
    end
```

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1, 1.2, 1.3, 1.5 | カード検索・詳細表示・日本語名表示 | CardSearchService, CardRepository | `CardRepository.search`, `CardRepository.getById` | - |
| 1.4 | オフライン時の検索・閲覧継続 | CardRepository | `CardRepository.search`（ローカルDBのみ参照） | - |
| 2.1, 2.2, 2.3, 2.5 | 所持エントリの登録・編集・削除・版単位の一意性 | CollectionService, CollectionRepository | `CollectionService.upsertEntry`, `CollectionRepository.deleteEntry` | - |
| 2.4 | 不正な数量の入力エラー | CollectionService | `CollectionService.upsertEntry`（バリデーション） | - |
| 3.1, 3.2, 3.3 | 所持コレクションの一覧・検索・オフライン利用 | CollectionRepository | `CollectionRepository.list` | - |
| 4.1 | エクスポート | BackupService | `BackupService.exportCollection` | - |
| 4.2, 4.3, 4.4 | インポート確認・置換・エラー処理 | BackupService, CollectionRepository | `BackupService.importCollection`, `CollectionRepository.replaceAll` | インポート（リストア）フロー |
| 5.1, 5.2, 5.3 | 非公式コンテンツ表示・画像無改変・無償閲覧 | UI（設定画面・カード詳細画面） | - | - |
| 6.1, 6.2, 6.7 | 初回同期・進捗・完了通知・更新日時表示 | CatalogSyncService | `CatalogSyncService.triggerSync`, `getLastSyncedAt` | カードマスターデータ初回同期フロー |
| 6.3, 6.4 | 24時間以上経過時の自動確認・手動更新 | CatalogSyncService | `CatalogSyncService.checkForUpdates`, `triggerSync` | カードマスターデータ初回同期フロー |
| 6.5, 6.6 | 取得失敗・利用制限時のフォールバック | CatalogSyncService, ScryfallClient | `ScryfallClient`のエラー型 | カードマスターデータ初回同期フロー |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|--------------|--------|--------------|--------------------------|-----------|
| CatalogSyncService | catalog/Service | マスターデータの取得・フィルタ・投入を統括 | 6.1-6.7 | ScryfallClient (P0), CardRepository (P0) | Service |
| CardRepository | catalog/Repository | cardsテーブルへの検索・参照・投入 | 1.1-1.5, 2.1, 2.5 | Local SQLite (P0) | Service, State |
| CollectionService | collection/Service | 所持エントリの登録・編集・削除のバリデーションとオーケストレーション | 2.1-2.5 | CollectionRepository (P0), CardRepository (P1) | Service |
| CollectionRepository | collection/Repository | collectionEntriesテーブルへのCRUD | 2.1-2.5, 3.1-3.3, 4.3 | Local SQLite (P0) | Service, State |
| BackupService | backup/Service | エクスポート・インポートのオーケストレーション | 4.1-4.4 | CollectionRepository (P0), 端末File System (P0) | Service |
| ScryfallClient | scryfall/External連携 | Scryfall Bulk Data APIへのアクセスとエラーマッピング | 6.1, 6.3, 6.5, 6.6 | Scryfall Bulk Data API (P0, External) | API |
| UI Screens（検索・詳細・一覧・設定） | UI | 各Serviceを呼び出し画面を描画 | 全要件（表示層） | 各Service (P0) | - |

### catalog ドメイン

#### CatalogSyncService

| Field | Detail |
|-------|--------|
| Intent | Scryfallのカードマスターデータを取得し、対象言語（en/ja）のみをフィルタしてCardRepositoryへ投入する |
| Requirements | 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7 |

**Responsibilities & Constraints**
- 初回起動時の全件取得、24時間以上経過後の更新確認、手動更新操作の受け口を提供する
- 取得・投入中はカード検索を利用不可にする状態を上位UIに通知する
- 取得失敗時は既存のカードマスターデータを変更しない（フェイルセーフ）

**Dependencies**
- Outbound: ScryfallClient — バルクデータのメタデータ取得・ダウンロード（P0）
- Outbound: CardRepository — フィルタ済み行のバッチ投入（P0）

**Contracts**: Service [x] / API [ ] / Event [ ] / Batch [x] / State [x]

##### Service Interface
```typescript
interface CatalogSyncService {
  triggerSync(mode: "initial" | "manual" | "background"): Promise<SyncResult>;
  checkForUpdates(): Promise<UpdateCheckResult>;
  getLastSyncedAt(): Promise<Date | null>;
  getSyncStatus(): SyncStatus;
}

type SyncResult =
  | { kind: "success"; syncedCount: number; syncedAt: Date }
  | { kind: "error"; error: CatalogSyncError };

type UpdateCheckResult =
  | { kind: "up-to-date" }
  | { kind: "update-available"; remoteUpdatedAt: Date };

type SyncStatus =
  | { kind: "idle" }
  | { kind: "in-progress"; processedCount: number }
  | { kind: "error"; error: CatalogSyncError };

type CatalogSyncError =
  | { kind: "network" }
  | { kind: "rate-limited"; retryAfterSeconds: number }
  | { kind: "parse-error"; message: string };
```
- Preconditions: `triggerSync("background")`はネットワーク接続があり、かつ前回同期から24時間以上経過している場合のみ実行される
- Postconditions: 成功時、`cards`テーブルは対象言語（en/ja）の最新データで更新され、`syncState`の`lastSyncedAt`が更新される
- Invariants: 同期失敗時、`cards`テーブルの既存データは変更されない

##### Batch / Job Contract
- Trigger: アプリ初回起動（`initial`）／設定画面からの手動操作（`manual`）／起動時の24時間経過判定（`background`）
- Input / validation: Scryfallバルクデータの`all_cards`エンドポイント。JSONL行ごとに`lang`が`en`/`ja`であることを検証してから取り込む
- Output / destination: `CardRepository.upsertMany`経由で`cards`テーブルへ反映
- Idempotency & recovery: `id`（Scryfall版UUID）を主キーとしたUPSERTのため、再実行しても重複は発生しない。バッチ単位のトランザクションにより部分失敗時も直前バッチまでは確定する

##### State Management
- State model: `SyncStatus`（idle/in-progress/error）をUIに公開し、進捗（`processedCount`）を画面に反映する
- Persistence & consistency: `syncState`テーブル（`lastSyncedAt`, `remoteUpdatedAt`）で最終同期時刻を永続化する
- Concurrency strategy: 同時に複数の同期処理を起動しない（実行中は新規トリガーを無視しキューイングしない、UIボタンを無効化する）

**Implementation Notes**
- Integration: `research.md`の「大量データのバッチ投入」方針（トランザクション＋500〜1000件バッチ）に従う
- Validation: JSONL行ごとの`lang`フィルタリングをストリーミング処理の一部として実施し、全件をメモリに展開しない
- Risks: `all_cards`のダウンロードサイズが大きいため、初回同期の所要時間について進捗表示とWi-Fi推奨の案内を行う

#### CardRepository

| Field | Detail |
|-------|--------|
| Intent | `cards`テーブル（カードマスターデータ）への検索・取得・投入を提供する |
| Requirements | 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.5 |

**Responsibilities & Constraints**
- カード名（英語名・日本語`printed_name`）による検索、IDによる単一カード取得を提供する
- 両面カードは取り込み時に表示用name/imageを解決済みの形で保存する（`card_faces`の生JSONは保持しない）
- 書き込みはCatalogSyncServiceからのバッチ投入のみを想定し、他コンポーネントからは参照専用で利用される

**Dependencies**
- Outbound: Local SQLite（drizzle-orm/expo-sqlite）（P0）

**Contracts**: Service [x] / API [ ] / Event [ ] / Batch [ ] / State [ ]

##### Service Interface
```typescript
interface CardRepository {
  search(query: CardSearchQuery): Promise<CardPrintingRow[]>;
  getById(id: string): Promise<CardPrintingRow | null>;
  upsertMany(rows: CardPrintingRow[]): Promise<void>;
}

interface CardSearchQuery {
  nameContains: string;
  limit: number;
  offset: number;
}

interface CardPrintingRow {
  id: string;
  oracleId: string;
  name: string;
  printedName: string | null;
  lang: "en" | "ja";
  setCode: string;
  setName: string;
  rarity: string;
  collectorNumber: string;
  finishes: Array<"nonfoil" | "foil" | "etched">;
  imageUris: { small: string; normal: string; large: string; png: string; artCrop: string; borderCrop: string } | null;
  artist: string | null;
}
```
- Preconditions: `search`は`nameContains`が空でないことを前提とする
- Postconditions: `upsertMany`は同一`id`の行を上書きし、新規`id`は追加する
- Invariants: `id`は常に一意（Scryfallの版UUID）

##### State Management
- State model: 読み取り専用ビューとして`useLiveQuery`をUI側で利用可能にするが、更新頻度は同期処理時のみのため高頻度な変更検知は不要
- Persistence & consistency: `cards`テーブル、主キー`id`

**Implementation Notes**
- Integration: 両面カードの`name`/`image_uris`解決ロジックは取り込み時（CatalogSyncService側）で行い、CardRepositoryは解決済みの値のみを扱う
- Risks: なし（読み取り専用の単純なクエリ層）

### collection ドメイン

#### CollectionService

| Field | Detail |
|-------|--------|
| Intent | 所持エントリの登録・編集・削除のバリデーションとオーケストレーション |
| Requirements | 2.1, 2.2, 2.3, 2.4, 2.5 |

**Responsibilities & Constraints**
- 所持数量が正の整数であることを検証する（2.4）
- 同一`cardId`でも`finish`（foil/nonfoil/etched）が異なれば別エントリとして扱う（2.5）
- カードの存在確認（`CardRepository.getById`）を行ってからエントリを作成する

**Dependencies**
- Outbound: CollectionRepository — 永続化（P0）
- Outbound: CardRepository — 登録対象カードの存在確認（P1）

**Contracts**: Service [x] / API [ ] / Event [ ] / Batch [ ] / State [ ]

##### Service Interface
```typescript
interface CollectionService {
  upsertEntry(input: UpsertEntryInput): Promise<Result<CollectionEntryView, CollectionValidationError>>;
  deleteEntry(entryId: string): Promise<void>;
}

interface UpsertEntryInput {
  cardId: string;
  finish: "nonfoil" | "foil" | "etched";
  quantity: number;
}

type Result<T, E> = { kind: "ok"; value: T } | { kind: "error"; error: E };

type CollectionValidationError =
  | { kind: "invalid-quantity" }
  | { kind: "card-not-found" };
```
- Preconditions: `quantity`は1以上の整数
- Postconditions: 同一`cardId`+`finish`の組み合わせが既存の場合は数量を更新し、存在しない場合は新規作成する
- Invariants: `(cardId, finish)`の組み合わせは一意

**Implementation Notes**
- Integration: なし
- Validation: `quantity <= 0`または非整数の場合は`invalid-quantity`を返し保存しない（2.4）
- Risks: なし

#### CollectionRepository

| Field | Detail |
|-------|--------|
| Intent | `collectionEntries`テーブルへのCRUDと、cardsとのJOINによる一覧表示用ビューの提供 |
| Requirements | 2.1, 2.2, 2.3, 2.5, 3.1, 3.2, 3.3, 4.3 |

**Responsibilities & Constraints**
- 所持コレクション一覧（カード名・画像・版情報・数量を含む）をカードマスターデータとJOINして提供する
- インポート時の全件置換（`replaceAll`）をトランザクション内で実行し、失敗時は既存データを保持する

**Dependencies**
- Outbound: Local SQLite（P0）

**Contracts**: Service [x] / API [ ] / Event [ ] / Batch [ ] / State [x]

##### Service Interface
```typescript
interface CollectionRepository {
  list(query?: { nameContains?: string }): Promise<CollectionEntryView[]>;
  upsert(cardId: string, finish: "nonfoil" | "foil" | "etched", quantity: number): Promise<CollectionEntryView>;
  deleteEntry(entryId: string): Promise<void>;
  replaceAll(entries: CollectionEntryImport[]): Promise<void>;
}

interface CollectionEntryView {
  id: string;
  cardId: string;
  cardName: string;
  printedName: string | null;
  setCode: string;
  lang: "en" | "ja";
  finish: "nonfoil" | "foil" | "etched";
  quantity: number;
  imageUrl: string | null;
}

interface CollectionEntryImport {
  cardId: string;
  finish: "nonfoil" | "foil" | "etched";
  quantity: number;
}
```
- Preconditions: `replaceAll`の入力は事前にBackupServiceでスキーマ検証済みであること
- Postconditions: `replaceAll`成功時、既存の全エントリはインポート内容に置き換わる
- Invariants: `(cardId, finish)`の一意性制約はDBのユニークインデックスで保証する

##### State Management
- State model: JOINクエリを伴うため、更新操作（upsert/deleteEntry/replaceAll）完了後にUI側で明示的な再フェッチをトリガーする（`useLiveQuery`のJOIN変更検知の既知の制限に対応、research.md参照）
- Persistence & consistency: `collectionEntries`テーブル、`(cardId, finish)`にユニークインデックス

**Implementation Notes**
- Integration: 一覧表示は`cards`とのJOINで`cardName`/`printedName`/`imageUrl`を解決する
- Risks: JOINクエリのライブ購読が不完全な場合があるため、明示的な再フェッチで補う（research.md参照）

### backup ドメイン

#### BackupService

| Field | Detail |
|-------|--------|
| Intent | 所持コレクションのエクスポート（JSON/CSV）とインポート（全件置換）を統括する |
| Requirements | 4.1, 4.2, 4.3, 4.4 |

**Responsibilities & Constraints**
- エクスポート時は現在の全所持エントリをJSONまたはCSV形式でファイル化し、共有シート経由で保存させる
- インポート時はファイル内容のスキーマ検証を行い、不正な場合は既存データを変更せずエラーを返す
- インポートの実行確認（既存データが置き換わる旨の警告）はUI側の責務とし、本サービスは確認後の実行のみを担う

**Dependencies**
- Outbound: CollectionRepository — 読み取り（エクスポート）・全件置換（インポート）（P0）
- External: expo-file-system, expo-sharing, expo-document-picker（P0）

**Contracts**: Service [x] / API [ ] / Event [ ] / Batch [ ] / State [ ]

##### Service Interface
```typescript
interface BackupService {
  exportCollection(format: "json" | "csv"): Promise<Result<{ fileUri: string }, BackupError>>;
  importCollection(fileUri: string): Promise<Result<{ importedCount: number }, BackupError>>;
}

type BackupError =
  | { kind: "invalid-format" }
  | { kind: "corrupted-file" }
  | { kind: "io-error" };
```
- Preconditions: `importCollection`はユーザーが上書き確認を完了した後にのみ呼び出される
- Postconditions: `importCollection`成功時、`CollectionRepository.replaceAll`が呼ばれ既存データが置換される
- Invariants: 検証失敗時は`CollectionRepository.replaceAll`を呼び出さない

**Implementation Notes**
- Integration: `expo-sharing`の`shareAsync`をエクスポートの保存経路として利用し、プラットフォーム分岐を最小化する（research.md参照）
- Validation: インポートファイルのスキーマ（`cardId`, `finish`, `quantity`の必須項目と型）を検証してから`replaceAll`を呼ぶ
- Risks: 不正なファイル選択によるインポート失敗はUIにエラー表示し、既存データは保持される

## Data Models

### Domain Model
- **CardPrinting**（集約ルート、catalogドメイン所有）: Scryfallの1版に対応。`id`で一意。読み取り専用（同期処理以外からは書き込まれない）
- **CollectionEntry**（集約ルート、collectionドメイン所有）: `CardPrinting`を参照し、`finish`単位で所持数量を保持する。ユーザー操作により作成・更新・削除される
- **不変条件**: `CollectionEntry`の`quantity`は1以上の整数。`(cardId, finish)`の組み合わせは一意

### Logical Data Model
- `cards` (1) — (0..N) `collection_entries`: 1つのカード版（`cards.id`）に対し、finish違いで最大3エントリ（nonfoil/foil/etched）が対応しうる
- `sync_state`: 単一行（シングルトン）でカタログの最終同期状態を保持

### Physical Data Model

**cards テーブル**
| Column | Type | Constraint |
|--------|------|------------|
| id | TEXT | PRIMARY KEY（Scryfall版UUID） |
| oracle_id | TEXT | NOT NULL, INDEX |
| name | TEXT | NOT NULL |
| printed_name | TEXT | NULL可 |
| lang | TEXT | NOT NULL（`en`\|`ja`） |
| set_code | TEXT | NOT NULL |
| set_name | TEXT | NOT NULL |
| rarity | TEXT | NOT NULL |
| collector_number | TEXT | NOT NULL |
| finishes | TEXT | NOT NULL（JSON配列文字列） |
| image_uris | TEXT | NULL可（JSON文字列） |
| artist | TEXT | NULL可 |

**collection_entries テーブル**
| Column | Type | Constraint |
|--------|------|------------|
| id | TEXT | PRIMARY KEY（UUID） |
| card_id | TEXT | NOT NULL, FOREIGN KEY → cards.id |
| finish | TEXT | NOT NULL（`nonfoil`\|`foil`\|`etched`） |
| quantity | INTEGER | NOT NULL, CHECK(quantity > 0) |
| created_at | TEXT | NOT NULL |
| updated_at | TEXT | NOT NULL |

- UNIQUE INDEX: `(card_id, finish)`

**sync_state テーブル**
| Column | Type | Constraint |
|--------|------|------------|
| id | INTEGER | PRIMARY KEY（常に1） |
| last_synced_at | TEXT | NULL可 |
| remote_updated_at | TEXT | NULL可（Scryfallバルクデータの`updated_at`） |

### Data Contracts & Integration

**エクスポートファイル形式（JSON）**
```json
{
  "exportedAt": "2026-07-07T09:00:00Z",
  "entries": [
    { "cardId": "7673784e-db4b-43a1-8d55-1bb9fc1e284f", "cardName": "Lightning Bolt", "finish": "nonfoil", "quantity": 4 }
  ]
}
```

**エクスポートファイル形式（CSV）**
```
cardId,cardName,finish,quantity
7673784e-db4b-43a1-8d55-1bb9fc1e284f,Lightning Bolt,nonfoil,4
```

- インポート時は`cardId`, `finish`, `quantity`の3項目を必須項目として検証する（`cardName`は参考情報でありインポート時の検証には使用しない）

## Error Handling

### Error Strategy
各層は判別可能なUnion型でエラーを表現し、UIはエラー種別ごとに具体的なメッセージを表示する。

### Error Categories and Responses
- **ネットワーク・外部サービスエラー**（CatalogSyncService/ScryfallClient）: `network`→再試行案内、`rate-limited`→待機時間を提示して再試行案内（6.5, 6.6）
- **入力検証エラー**（CollectionService）: `invalid-quantity`→フィールドレベルのエラー表示（2.4）
- **ファイル形式エラー**（BackupService）: `invalid-format`/`corrupted-file`→インポート中止とエラー提示、既存データ保持（4.4）

### Monitoring
個人利用アプリのため外部監視基盤は導入しない。同期失敗・インポート失敗は端末内ログとして記録し、設定画面から最終同期状態を確認できるようにする（6.7）。

## Testing Strategy

### Unit Tests
- `CollectionService.upsertEntry`: 数量0以下・非整数を渡した場合に`invalid-quantity`を返すこと（2.4）
- `CollectionService.upsertEntry`: 同一`cardId`で`finish`が異なる場合、別エントリとして作成されること（2.5）
- `CardRepository`の両面カード解決ロジック: `card_faces`がある場合に先頭面の`name`/`image_uris`が採用されること
- `CatalogSyncService`のフィルタリング: `lang`が`en`/`ja`以外の行が投入対象から除外されること

### Integration Tests
- `CatalogSyncService.triggerSync("initial")` → `CardRepository`への投入 → `CardSearchService`での検索結果反映までの一連の流れ
- `CollectionService.upsertEntry` → `CollectionRepository.list`で一覧に反映されることの確認（JOINクエリの明示的再フェッチ含む）
- `BackupService.exportCollection` → `BackupService.importCollection`のラウンドトリップで、元の所持データと一致すること
- 不正な形式のファイルを`importCollection`に渡した場合、既存の`collection_entries`が変更されないこと（4.4）

### E2E/UI Tests
- 初回起動時、同期完了まで検索機能が無効化され、完了後に検索が可能になる一連の画面遷移（6.1, 6.2）
- カード検索→詳細表示→版・Foil区分・数量を指定して登録→所持コレクション一覧に反映される一連の操作
- インポート操作時に確認ダイアログが表示され、キャンセルした場合は既存データが変更されないこと（4.2）

## Optional Sections

### Security Considerations
- 認証機能は持たないため、端末のロック機構に依拠する（アプリレベルの追加認証は本スペックの対象外）
- Scryfallから取得した画像・データの改変禁止、非公式コンテンツ表示義務を遵守する（5.1, 5.2, 5.3）。UI Screensの実装で、カード画像表示箇所に`artist`名を常時表示する

### Performance & Scalability
- 初回同期はバッチ単位（500〜1000件）のトランザクションで実施し、UIブロッキングを避けるため進捗を段階的に通知する（research.md参照）
- 所持コレクション一覧のJOINクエリはカード件数が数千件規模でも実用的な応答時間を想定するが、実装時に実機でのクエリ性能を確認する
