# Implementation Plan

- [ ] 1. 基盤: プロジェクトセットアップとデータ層
- [x] 1.1 Expoプロジェクト初期化とディレクトリ構成
  - Expo（管理ワークフロー）でTypeScriptプロジェクトを作成する
  - design.mdのFile Structure Planに沿って `app/`, `src/db/`, `src/catalog/`, `src/collection/`, `src/backup/`, `src/scryfall/`, `src/shared/` のディレクトリを作成する
  - 依存パッケージ（expo-sqlite, drizzle-orm, drizzle-kit, expo-image, expo-file-system, expo-sharing, expo-document-picker, expo-router）を導入する
  - 観測可能な完了状態: `npx expo start` でアプリが起動し、空のホーム画面が表示される

- [x] 1.2 Drizzleスキーマ定義とSQLite接続基盤
  - `cards`, `collection_entries`, `sync_state` の3テーブルをDrizzleスキーマとして定義する（design.md Physical Data Model準拠）
  - `collection_entries`に`(card_id, finish)`のユニークインデックスを設定する
  - `openDatabaseSync({ enableChangeListener: true })` + `drizzle()` + `useMigrations`による起動時マイグレーション適用を実装する
  - `drizzle-kit generate`によるマイグレーションファイル生成とMetro/Babel設定（`.sql`インポート対応）を行う
  - 観測可能な完了状態: アプリ起動時にマイグレーションが適用され、3テーブルに対してクエリが実行できる

- [x] 1.3 共有エラー型の定義
  - `NetworkError`, `RateLimitError`, `ParseError`, `ValidationError`, `IOError`等の判別可能なUnion型を`src/shared/errors.ts`に定義する
  - 観測可能な完了状態: 各Serviceインターフェースがこれらの型をimportして利用できる状態になる

- [ ] 2. カードマスターデータ機能（catalogドメイン）
- [x] 2.1 (P) Scryfallクライアントの実装
  - Scryfall Bulk Data APIのメタデータ取得（bulk-data一覧から`all_cards`の`download_uri`と`updated_at`を取得）を実装する
  - ストリーミングダウンロードとJSONL行単位の逐次パースを実装する
  - ネットワークエラー・レート制限エラーを共有エラー型にマッピングする
  - 観測可能な完了状態: `all_cards`のメタデータ取得とストリーミングダウンロードが単体テストで確認できる
  - _Requirements: 6.1, 6.5, 6.6_
  - _Boundary: ScryfallClient_
  - _Depends: 1.3_

- [x] 2.2 (P) カードマスターデータのリポジトリ実装
  - `cards`テーブルへの`search(nameContains)`, `getById(id)`, `upsertMany(rows)`を実装する
  - 両面カード(`card_faces`)の表示用name/image_urisを解決するロジックを実装する（先頭面を採用）
  - 観測可能な完了状態: 単体テストで、通常カードと両面カードの両方について正しいname/imageが解決されることを確認できる
  - _Requirements: 1.1, 1.2, 1.5, 2.1, 2.5_
  - _Boundary: CardRepository_
  - _Depends: 1.2_

- [x] 2.3 マスターデータ同期オーケストレーションの実装
  - ScryfallClientからのストリーミング行を`lang`(en/ja)でフィルタし、500〜1000件単位で`CardRepository.upsertMany`へバッチ投入するパイプラインを実装する
  - 初回起動時の全件取得と進捗通知（`processedCount`）を実装する
  - 観測可能な完了状態: 初回同期実行後、`cards`テーブルにen/jaの行のみが投入されている状態を統合テストで確認できる
  - _Requirements: 6.1, 6.2_
  - _Depends: 2.1, 2.2_

- [x] 2.4 マスターデータ更新確認・手動更新・状態表示の実装
  - 前回同期から24時間以上経過した場合の自動更新確認(`checkForUpdates`)を実装する
  - 手動更新トリガーと`sync_state`への最終同期日時永続化を実装する
  - 取得・更新失敗時に既存データを変更しないフェイルセーフを実装する
  - 観測可能な完了状態: 24時間未満の場合は自動更新が発生せず、手動更新は常に実行できることを単体テストで確認できる
  - _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7_
  - _Depends: 2.3_

- [x] 2.5 カード検索・詳細閲覧UIの実装
  - `app/_layout.tsx`で`useDatabaseMigrations()`（1.2で実装済み）を呼び出し、マイグレーション完了までレンダリングをゲーティングする
  - カード名検索画面（英語名・日本語名対応）と検索結果一覧を実装する（`card/[id].tsx`の閲覧部分を含む）
  - カード詳細画面（画像、レアリティ、セット、言語、Foil/非Foil区分の表示）を実装する
  - カード画像表示箇所にアーティスト名を常に併記する
  - 初回同期未完了時は検索機能を無効化し取得中である旨を表示する
  - 観測可能な完了状態: アプリ起動時にマイグレーションが適用されてからUIが描画され、ネットワーク接続の有無に関わらず、ローカルDBへの同期済みデータに対して同一の検索結果が得られることをE2Eで確認できる
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 5.2, 6.2_
  - _Boundary: CardSearchScreen, CardDetailScreen, app/_layout.tsx（マイグレーション配線）_
  - _Depends: 2.4_

- [ ] 3. 所持コレクション管理機能（collectionドメイン）
- [ ] 3.1 (P) 所持コレクションのリポジトリ実装
  - `collection_entries`のCRUD(`list`, `upsert`, `deleteEntry`)と`cards`とのJOINによる一覧ビュー取得を実装する
  - インポート用の全件置換`replaceAll`をトランザクション内で実装する
  - 観測可能な完了状態: 単体テストで`upsert`/`deleteEntry`/`replaceAll`の各操作後に`list()`の結果が正しく反映されることを確認できる
  - _Requirements: 2.1, 2.2, 2.3, 2.5, 3.1, 3.2, 3.3, 4.3_
  - _Boundary: CollectionRepository_
  - _Depends: 1.2_

- [ ] 3.2 所持コレクションのバリデーション・サービス実装
  - 所持数量が1以上の整数であることのバリデーションを実装する
  - 同一`cardId`でも`finish`(foil/nonfoil/etched)が異なれば別エントリとして扱う`upsert`ロジックを実装する
  - 登録対象カードの存在確認(`CardRepository.getById`)を実装する
  - 観測可能な完了状態: 不正な数量入力時に`invalid-quantity`エラーが返り保存されないことを単体テストで確認できる
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
  - _Depends: 3.1, 2.2_

- [ ] 3.3 カード登録・編集UIの実装
  - カード検索結果から特定の版・Foil区分・数量を指定して登録する画面を実装する（2.5で作成した`card/[id].tsx`に登録UIを追加する）
  - 既存所持エントリの数量編集・削除操作を実装する
  - 観測可能な完了状態: 登録操作後、所持コレクション一覧に新しいエントリが反映されることをE2Eで確認できる
  - _Requirements: 2.1, 2.2, 2.3, 2.4_
  - _Boundary: CardDetailScreen（2.5の画面への追加実装）_
  - _Depends: 2.5, 3.2_

- [ ] 3.4 所持コレクション一覧・検索UIの実装
  - 所持コレクション全件の一覧表示（カード名・画像・版情報・数量）を実装する
  - カード名による絞り込み検索を実装する
  - カード画像表示箇所にアーティスト名を常に併記する
  - 観測可能な完了状態: ネットワーク接続がない状態でも、保存済みの所持コレクションの一覧・絞り込み検索が機能することをE2Eで確認できる
  - _Requirements: 3.1, 3.2, 3.3, 5.2_
  - _Depends: 3.2_

- [ ] 4. バックアップ・リストア機能（backupドメイン）
- [ ] 4.1 (P) エクスポート機能の実装
  - 所持コレクション全件をJSON形式・CSV形式でファイル出力する処理を実装する
  - expo-sharingの`shareAsync`によるファイル共有・保存を実装する
  - 観測可能な完了状態: エクスポート実行後、正しいスキーマのJSON/CSVファイルが生成され共有シートが起動することを確認できる
  - _Requirements: 4.1_
  - _Boundary: BackupService_
  - _Depends: 3.1_

- [ ] 4.2 インポート機能の実装
  - expo-document-pickerによるファイル選択とスキーマ検証(`cardId`, `finish`, `quantity`の必須項目・型チェック)を実装する
  - 検証成功時に`CollectionRepository.replaceAll`を呼び出す処理を実装する
  - 不正な形式・破損ファイルの場合にインポートを中止し既存データを変更しない処理を実装する
  - 観測可能な完了状態: 不正なファイルをインポートした場合に既存の所持コレクションが変更されないことを単体テストで確認できる
  - _Requirements: 4.2, 4.3, 4.4_
  - _Depends: 4.1_

- [ ] 4.3 バックアップ・リストアUIの実装
  - 設定画面にエクスポート操作・インポート操作のUIを実装する
  - インポート実行前に既存データが置き換わる旨の警告と確認ダイアログを実装する
  - 観測可能な完了状態: インポート確認ダイアログでキャンセルした場合、既存データが変更されないことをE2Eで確認できる
  - _Requirements: 4.1, 4.2, 4.3, 4.4_
  - _Depends: 4.2_

- [ ] 5. 非公式コンテンツ表示とコンプライアンス対応の実装
  - アプリ起動時または設定画面に、Wizards of the CoastおよびScryfallの非公式ファンコンテンツである旨の通知を実装する
  - アプリ内のいかなる画面でもカードデータ・画像の閲覧に課金・会員登録・アンケート回答等を要求しないことを確認する
  - 観測可能な完了状態: アプリ起動時または設定画面で非公式コンテンツ通知が表示されることを確認できる
  - _Requirements: 5.1, 5.3_

- [ ] 6. 統合検証
- [ ] 6.1 初回同期〜検索可能化までの統合テスト
  - アプリ初回起動から同期完了、検索可能状態に至るまでの一連の流れを検証する
  - 観測可能な完了状態: 統合テストが初回起動シナリオを再現し合格する
  - _Requirements: 6.1, 6.2, 6.7_
  - _Depends: 2.5_

- [ ] 6.2 カード登録〜コレクション反映のE2E検証
  - カード検索から登録、所持コレクション一覧への反映までの一連のユーザーフローを検証する
  - 観測可能な完了状態: E2Eテストが登録フローを再現し合格する
  - _Requirements: 1.1, 1.2, 2.1, 2.2, 3.1, 3.2_
  - _Depends: 3.4_

- [ ] 6.3 バックアップ・リストアのラウンドトリップ検証
  - エクスポートしたファイルをインポートし、元の所持データと一致することを検証する
  - 観測可能な完了状態: ラウンドトリップテストが合格する
  - _Requirements: 4.1, 4.2, 4.3, 4.4_
  - _Depends: 4.3_

- [ ] 6.4 障害系（ネットワーク断・レート制限・不正ファイル）の検証
  - ネットワーク断時のオフライン動作、レート制限時のフォールバック、不正インポートファイルのエラー処理を検証する
  - 観測可能な完了状態: 各障害シナリオでアプリがクラッシュせず、既存データが保持されエラーメッセージが表示されることを確認できる
  - _Requirements: 1.4, 3.3, 6.5, 6.6, 4.4_
  - _Depends: 6.1, 6.2, 6.3_

## Implementation Notes
- 2.5: UIテスト基盤として`jest-expo` + `@testing-library/react-native`を採用（`npm test`）。`src/`配下の`node --test`系コマンドとは完全に分離（`jest.config.js`の`testPathIgnorePatterns`で`src/`を除外）。後続のUIタスク（3.3, 3.4, 4.3, 5）はこの構成を踏襲すること。`jest`/`@types/jest`はjest-expoが要求するバージョン（`~29.7.0` / `29.5.14`）に固定が必要（最新版を入れるとexpo-doctorが互換性エラーを出す）。
- 2.5: design.mdのアーキテクチャ図にある「CardSearchService」はComponents and InterfacesセクションにもFile Structure Planにも実体がない軽微な仕様ギャップ。画面は`app/_catalogContext.tsx`経由で`CardRepository`を直接呼び出す方式で解決（新規service層は作らない）。レビューでも妥当と判断されたが、design.mdの整合性のため将来的に一文追記してもよい。
- 2.5: **実バグを発見・修正**: `babel.config.js`（タスク1.2で作成）に`babel-plugin-inline-import`が設定されておらず、Metroが`.sql`マイグレーションファイルをJavaScriptとしてパースしようとしてバンドル時に失敗していた。タスク1.2の検証は`node --test`のみで実際のMetro/Expoバンドルを一度も通していなかったため見逃されていた。`babel-plugin-inline-import`を追加し`plugins: [['inline-import', { extensions: ['.sql'] }]]`を設定して解決。**教訓**: `app/`配下の実装を伴うタスクでは、`tsc`/`jest`だけでなく実際に`npx expo start`でMetroバンドルが起動することを都度確認すること。
- 2.5: カード画像表示には必ず`expo-image`（`cachePolicy="disk"`）を使用すること。`react-native`の`Image`を使うとdesign.mdの既知のメモリ増大対策（research.md参照）が無効になる（レビューで検出・修正済み）。`resizeMode`ではなく`contentFit`プロパティを使う点に注意。
- 2.3: `checkForUpdates()`は2.3では`remoteUpdatedAt`の単純比較のみを実装（正直なスタブ）。24時間経過判定のゲーティングはタスク2.4で追加すること（要件6.3, 6.4はタスク2.3の対象外で2.4の対象）。
- 2.3: 並行同期防止のガードは、design.mdの`SyncResult`型に「実行中のためスキップ」を表す専用バリアントが無いため、`{kind:"success", syncedCount:0}`を返す（合成結果）。ランタイムで区別する手段が現状ないため、2.4/2.5でUIがこの戻り値をユーザー向け完了通知として扱う前に、ログ等で区別可能にすることを検討すること。
- 2.2: 両面カード(`card_faces`)のname/image_uris解決ロジックはCardRepositoryではなくCatalogSyncService(2.3)側の責務（design.mdのCardRepository Implementation Notesに明記）。2.3実装時はここで解決済みの平坦な`name`/`imageUris`を`CardRepository.upsertMany`に渡すこと。
- 2.2: `node --test`でsrc配下のTypeScriptファイル間の実行時import解決には`src/catalog/registerTsResolveHook.mjs`（相対specifierへの`.ts`拡張子解決フック）が必要。型のみimportのモジュール（2.1のscryfallClient等）では不要だが、実行時import（Drizzleスキーマ等）を含むモジュールのテストでは`node --import ./src/catalog/registerTsResolveHook.mjs --test <file>`の形で利用する。
- 2.2: CardRepositoryのテストは`drizzle-orm/sqlite-proxy`(node:sqlite裏付け)を使用し、本番の`expo-sqlite`ドライバ(`src/db/client.ts`)には手を加えず、DBインスタンスを注入可能な設計とすることでテスト容易性を確保。
- 1.2: research.mdはDrizzleのExpoアダプタを`@rc`/`@next`タグ配布とリスク視していたが、実際にインストールされた`drizzle-orm@0.45.2`は安定版であり`expo-sqlite/migrator`のuseMigrationsが正しく動作することを確認済み（懸念解消）。
- 1.2: `app/_layout.tsx`への`useDatabaseMigrations()`配線は意図的にタスク2.5へ委譲（境界の都合上）。2.5のタスク詳細に明記済み。
- 1.1: `expo-router`の`react-dom: '*'`peer依存（Web向けオプション機能用）が、テンプレート既定の`react`バージョンと衝突するため、`.npmrc`に`legacy-peer-deps=true`を設定して回避。本アプリはモバイル専用でreact-domは未導入のため安全。次回Expo SDKアップグレード時に再検証すること。
- 1.1で確立した検証コマンド: `npx tsc --noEmit`（型チェック）, `npx expo-doctor`（設定健全性チェック）。テストランナー・lintは未設定（後続タスクで必要に応じて追加）。
