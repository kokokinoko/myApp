# Research & Design Decisions

## Summary
- **Feature**: `mtg-collection-tracker`
- **Discovery Scope**: New Feature（グリーンフィールド、フルディスカバリー実施）
- **Key Findings**:
  - Scryfallの`default_cards`バルクデータは基本的に英語版のみで、英語版と日本語版が併存するカードは日本語版を含まない。日本語版を含む全版データには`all_cards`（全言語、非圧縮約2.56GB）が必要。
  - `all_cards`をダウンロードした上で、パース時に英語（en）・日本語（ja）以外の言語行を除外して端末DBに保存することで、端末側の保存容量を大幅に削減できる（ユーザー確認済み・採用）。
  - Drizzle ORMのExpo SQLite連携（`drizzle-orm/expo-sqlite`）は現時点で`@rc`/`@next`タグ配布であり、安定版ではない。バージョン固定とSDKアップグレード時の再検証が必要なリスク項目。
  - `useLiveQuery`は`enableChangeListener: true`を明示しない限り再描画が発生しない。JOINを含むクエリの変更検知に既知の制限があるため、所持コレクション一覧（`collection_entries` + `cards`のJOIN）はクエリ構成に注意が必要。
  - 大量行（数万〜十万件規模）の一括投入は、トランザクション＋バッチ単位（500〜1000件/回）のINSERTで性能を確保する。

## Research Log

### Scryfallバルクデータの種別とカードオブジェクトのスキーマ
- **Context**: マスターデータ（カード名・画像・レアリティ・言語・Foil区分）のローカルデータモデルを正しく設計するため
- **Sources Consulted**: `https://api.scryfall.com/bulk-data`（ライブAPIレスポンス）、`https://api.scryfall.com/cards/named`、`https://api.scryfall.com/cards/search`、Scryfall公式ブログ（Etched Foils/Glossy Cards、Double-sided card updates）
- **Findings**:
  - バルクデータ種別: `oracle_cards`（Oracle IDごとに1件、約179MB）／`unique_artwork`（アートワークごとに1件、約263MB）／`default_cards`（英語版中心、約556MB）／`all_cards`（全言語、約2.56GB）／`rulings`（裁定、約25MB）
  - カードオブジェクトの主要フィールド: `id`（版ごとのUUID、一意）、`oracle_id`（同一カードの全版・全言語で共通のUUID）、`name`（英語名。両面カードは`"表 // 裏"`の連結）、`printed_name`（現地語名。両面カードは`card_faces[i].printed_name`に格納）、`lang`、`set`/`set_name`、`rarity`、`collector_number`（文字列）、`finishes`（`["nonfoil","foil","etched"]`等の配列。旧`foil`/`nonfoil`真偽値フィールドは非推奨）、`image_uris`（`small`/`normal`/`large`/`png`/`art_crop`/`border_crop`。両面カードは`card_faces[i].image_uris`に格納され、トップレベルの`image_uris`は存在しない）、`artist`/`artist_ids`
  - 両面カードの表示名・画像取得は `card.card_faces?.[0]?.name ?? card.name` / `card.card_faces?.[0]?.image_uris ?? card.image_uris` のパターンが公式推奨と一致
  - 著作権・アーティスト表示: 専用の著作権フィールドは存在せず、`artist`フィールドをUIに常時表示することが利用規約順守の実務的対応
- **Implications**: `cards`テーブルの主キーはScryfallの`id`（版単位）とし、`oracle_id`を検索・グルーピング用の副次キーとして保持する。両面カード対応のため、表示用name/imageは取り込み時に正規化して1カラムに解決する（`card_faces`の生JSONは保持せず、解決済みの値を保存）。

### 対応言語データのフィルタリング戦略
- **Context**: 日本語版カードもオフライン検索・登録対象に含める（要件1.4, 1.5, 2.5）ため、`all_cards`が必要と判明。ただし2.56GBは端末保存コストが大きい
- **Findings**: `all_cards`ファイル自体のダウンロードは避けられないが、JSONL形式（1行1オブジェクト）のため、行単位のストリーミングパースが可能。パース時に`lang`が`en`または`ja`以外の行を除外してからSQLiteに投入すれば、端末DBの実質サイズは英語版+日本語版相当分（全体の一部）に抑えられる
- **Decision**: ユーザー確認の上、この方式（全体ダウンロード＋en/jaフィルタ後保存）を採用
- **Implications**: 初回同期の所要時間・データ通信量はダウンロードサイズ（約2.56GB非圧縮、gzip版はより小さい）に依存する。Wi-Fi推奨の案内、進捗表示、中断・再開への配慮が設計上必要（本スペックでは中断再開は簡易リトライ案内に留め、詳細な再開機構は将来の改善候補とする）

### Expoにおけるローカル永続化とライブクエリ
- **Context**: `expo-sqlite` + Drizzle ORMの組み合わせで、所持コレクションの変更をUIにリアクティブに反映する方法を確認
- **Sources Consulted**: `https://orm.drizzle.team/docs/connect-expo-sqlite`
- **Findings**:
  - 接続: `openDatabaseSync(name, { enableChangeListener: true })` → `drizzle(expo)`。`enableChangeListener`を明示しないと`useLiveQuery`が再描画されない
  - マイグレーション: `drizzle-kit generate`でビルド時にSQLマイグレーションを生成し、`drizzle-orm/expo-sqlite/migrator`の`useMigrations`でアプリ起動時に適用する。Metro/Babel設定（`.sql`インポート対応）が必要
  - 既知の制限: JOINを含むクエリの変更検知が不完全な場合がある。所持コレクション一覧はcards+collection_entriesのJOINになるため、更新操作後は明示的な再取得を行うか、ベーステーブル（collection_entries）の変更を監視する設計とする
- **Implications**: 所持コレクション一覧の再描画は、JOINクエリのライブ購読に全面依存せず、更新操作完了時に明示的な再フェッチをトリガーする設計とする（Component設計で吸収）

### ファイルのエクスポート・インポート
- **Context**: JSON/CSVによるバックアップ・リストア機能（要件4）の実装パターン確認
- **Sources Consulted**: `https://docs.expo.dev/versions/latest/sdk/filesystem/`, `https://docs.expo.dev/versions/latest/sdk/sharing/`, `https://docs.expo.dev/versions/latest/sdk/document-picker/`
- **Findings**: 書き込みは`expo-file-system`、共有/保存は`expo-sharing`の`shareAsync`（iOS/Android共通のシェアシートで動作、追加のプラットフォーム分岐が不要）、インポートのファイル選択は`expo-document-picker`。Android専用のStorage Access Frameworkによる直接保存は任意の拡張機能として扱い、MVPでは`shareAsync`に統一する
- **Implications**: バックアップ機能の実装がシンプルになり、プラットフォーム分岐を最小化できる

### 画像キャッシュとリスト表示
- **Context**: 検索結果・コレクション一覧での大量カード画像表示のパフォーマンス確認
- **Findings**: `expo-image`の`cachePolicy="disk"`を推奨（`memory`/`memory-disk`は既知のメモリ増大issueあり）。大量画像グリッドには仮想化リスト（FlashList）を組み合わせる
- **Implications**: 一覧系UIコンポーネントの実装方針として記録（UI実装詳細のため、design.mdでは方針レベルに留める）

### 大量データのバッチ投入
- **Context**: 数万件規模のカードデータをexpo-sqliteへ投入する際の性能確保
- **Findings**: トランザクションでラップし、500〜1000件単位でバッチINSERTする方式が有効。ファイル全体をメモリに展開せず、JSONL行単位でストリーミング処理する
- **Implications**: `CatalogSyncService`の同期処理は「ストリーミング読込→行フィルタ→バッチ蓄積→トランザクションINSERT」のパイプラインとして設計する

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| レイヤードアーキテクチャ（Types → DB → Repository → Service → UI） | 責務を層ごとに分離し、依存方向を一方向に固定 | 個人開発でも理解しやすく、テスト容易性が高い。層ごとに独立実装可能 | 小規模アプリには一部オーバーヘッドの可能性 | 本プロジェクトの規模・単一開発者という制約に合致するため採用 |
| フィーチャーごとの垂直スライス（Feature-Sliced） | カタログ機能・所持管理機能・バックアップ機能を独立モジュール化 | 機能追加（将来スペック）時の影響範囲が明確 | 層構造との併用が必要で、単独では依存方向の規律が弱い | レイヤード構成の中でフィーチャー単位のディレクトリ分割として部分的に採用 |

**採用**: レイヤードアーキテクチャを基本とし、フィーチャー（catalog/collection/backup）ごとにディレクトリを分割する折衷案。依存方向: Types → DB(schema/client) → Repository → Service → UI。

## Design Decisions

### Decision: マスターデータの取得範囲とローカルフィルタリング
- **Context**: 日本語版カードを含む全版データが必要（要件1.5, 2.5）だが、`all_cards`は2.56GBと大きい
- **Alternatives Considered**:
  1. `default_cards`のみ使用 — 軽量だが日本語版が欠落し要件を満たさない
  2. `all_cards`を全言語のまま保持 — 要件は満たすが端末容量を最も圧迫する
  3. `all_cards`をダウンロードし、パース時にen/ja以外を除外して保存
- **Selected Approach**: 3
- **Rationale**: ダウンロード自体は避けられないが、端末側の永続化容量とその後のクエリ性能を最小化できる。ユーザーは日本語プレイヤーであり、英語・日本語以外の言語版を所持する可能性は低い
- **Trade-offs**: 初回ダウンロード量（約2.56GB分のトラフィック）は変わらないが、端末DBサイズと以降のクエリ性能は改善する。まれに他言語（独・仏等）の所持カードがある場合は対象外となる（Non-Goalsとして明記）
- **Follow-up**: 実装時にgzip版（`jsonl_download_uri`）のダウンロードサイズを実測し、Wi-Fi推奨の案内文言を検討する

### Decision: Drizzle ORM（Expo SQLite連携）の採用可否
- **Context**: `drizzle-orm/expo-sqlite`は`@rc`/`@next`タグで配布されており、安定版タグではない
- **Alternatives Considered**:
  1. 生のexpo-sqlite APIのみで実装（ORMなし）
  2. Drizzle ORMを採用し、バージョンを固定
- **Selected Approach**: 2
- **Rationale**: 型安全なクエリ記述とマイグレーション管理の恩恵が大きく、個人開発の速度を優先する本プロジェクトの方針に合致する
- **Trade-offs**: SDKバージョンアップ時に非互換が生じるリスクがあるため、バージョン固定と動作確認をリリースプロセスに組み込む
- **Follow-up**: 実装時に最新の安定寄りバージョンを選定し、`package.json`で固定する

### Decision: 所持コレクション一覧のライブ更新方式
- **Context**: `useLiveQuery`のJOINクエリに対する変更検知の既知の制限
- **Alternatives Considered**:
  1. JOINクエリを`useLiveQuery`にそのまま委ねる
  2. 更新操作（登録・編集・削除）完了時にベースクエリを明示的に再実行する
- **Selected Approach**: 2
- **Rationale**: 既知の制限により一覧が更新されない不具合を避けるため、確実性を優先する
- **Trade-offs**: 完全にリアクティブな実装より若干のコード量増加を伴うが、動作の確実性を優先する
- **Follow-up**: 実装時に`enableChangeListener`の効果を実機で確認する

## Risks & Mitigations
- マスターデータの初回ダウンロードサイズが大きく、モバイル回線では時間・通信量の負担になる — Wi-Fi環境での実行を推奨する案内と進捗表示で軽減
- Drizzle ExpoアダプタがRCタグ配布で将来の破壊的変更リスクがある — バージョン固定とSDKアップグレード時の回帰確認をプロセス化
- `useLiveQuery`のJOINクエリ変更検知の不完全性によりUIが更新されない — ベーステーブル変更時の明示的再フェッチで回避
- Scryfall利用制限（レート制限・Bulk Data再生成間隔12〜24時間）を超えた頻繁な同期はサーバー側にも無意味 — 24時間未満の自動再同期を行わない設計とする

## References
- [Scryfall Bulk Data API](https://api.scryfall.com/bulk-data) — バルクデータ種別・サイズの一次情報
- [Scryfall API Docs](https://scryfall.com/docs/api) — カードオブジェクトスキーマ、利用規約
- [Drizzle ORM: Expo SQLite](https://orm.drizzle.team/docs/connect-expo-sqlite) — 接続・マイグレーション・ライブクエリ設定
- [Expo FileSystem](https://docs.expo.dev/versions/latest/sdk/filesystem/) / [Sharing](https://docs.expo.dev/versions/latest/sdk/sharing/) / [DocumentPicker](https://docs.expo.dev/versions/latest/sdk/document-picker/) — エクスポート・インポート実装パターン
- [Expo Image](https://docs.expo.dev/versions/latest/sdk/image/) — 画像キャッシュポリシー
