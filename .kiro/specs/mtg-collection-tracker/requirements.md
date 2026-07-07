# Requirements Document

## Project Description (Input)
日本語のMagic: The Gatheringプレイヤーである本人は、紙のカードで大量にプレイしているが、どのカードを何枚所持しているか把握・管理できていない。現状、収集管理の仕組みは存在せず、記憶や紙ベースでの管理が破綻している。

スマートフォンから、所持しているMTGカードとその枚数をいつでも確認・登録・更新できる状態にしたい。

React Native（Expo管理ワークフロー）によるiOS/Androidネイティブアプリを開発する。カードのマスターデータ（カード名・画像・レアリティ・セット等、日本語名含む）はScryfall APIから取得する。所持データはバックエンドを持たず、端末内のSQLite（expo-sqlite + Drizzle ORM）にローカル保存する。データ消失対策として、JSON/CSV形式でのエクスポート・インポート機能を含める。

スコープ内: カード検索・閲覧、所持カードの登録・枚数管理（追加・編集・削除）、所持コレクションの一覧表示・検索、JSON/CSVエクスポート・インポート。
スコープ外: スキャン/OCR等の入力効率化、デッキ構築、相場・価格管理、複数端末間の同期・バックエンド連携（いずれも将来スペック）。

詳細な背景・技術検証結果は `.kiro/specs/mtg-collection-tracker/brief.md` を参照。

## Introduction
日本語のMagic: The Gatheringプレイヤーが、紙媒体で所持しているカードを特定の版（セット・言語・Foil/非Foil区分）単位で管理し、スマートフォンからいつでも確認・登録・更新できるようにする機能。カードのマスターデータはScryfall APIから取得し、所持データは端末内にローカル保存される。端末紛失や機種変更によるデータ消失に備え、エクスポート・インポートによるバックアップ・リストア機能を含む。

## Boundary Context (Optional)
- **In scope**: カードマスターデータの検索・閲覧、所持カードの登録・編集・削除（セット・言語・Foil/非Foil区分単位）、所持コレクションの一覧表示・検索、ファイルエクスポート・インポートによるバックアップ・リストア
- **Out of scope**: カード入力の効率化（スキャン・OCR・バーコード読み取り）、デッキ構築、相場・価格管理、複数端末間の同期・アカウント機能
- **Adjacent expectations**: 本機能はScryfallが提供するカードマスターデータの正確性・可用性に依存する。カードマスターデータは端末内に全件保持されるため、ネットワーク接続がない場合でもカード検索・所持コレクションの閲覧・登録操作は可能だが、マスターデータ自体の更新（新セット反映等）にはネットワーク接続が必要である

## Requirements

### Requirement 1: カードマスターデータの検索・閲覧
**Objective:** As a プレイヤー, I want カード名や条件でカードを検索し詳細を閲覧できる, so that 所持登録したいカードの正しい版を見つけられる

#### Acceptance Criteria
1. When ユーザーがカード名（英語名または日本語名）で検索を実行した場合, the Collection Tracker shall 一致するカード候補（複数の版を含む）を一覧表示する
2. When ユーザーが検索結果からカードを選択した場合, the Collection Tracker shall そのカードの詳細情報（カード名、画像、レアリティ、セット、言語、Foil/非Foil区分）を表示する
3. If 検索条件に一致するカードが存在しない場合, then the Collection Tracker shall 該当するカードが見つからない旨のメッセージを表示する
4. While ネットワーク接続がない状態にある場合, the Collection Tracker shall 端末内に保存済みのカードマスターデータを用いてカード検索および詳細閲覧を利用可能な状態に保つ
5. Where 日本語版のカードが存在する場合, the Collection Tracker shall 検索結果および詳細表示に日本語のカード名を表示する

### Requirement 2: 所持カードの登録・管理（版単位）
**Objective:** As a プレイヤー, I want 所持しているカードを特定の版（セット・言語・Foil/非Foil）単位で登録・編集・削除できる, so that 実際の収集状況を正確に反映できる

#### Acceptance Criteria
1. When ユーザーが検索結果から特定の版のカードを選択し所持数を入力して登録操作を行った場合, the Collection Tracker shall そのセット・言語・Foil/非Foil区分に紐づく所持エントリを新規作成し、指定された枚数を保存する
2. When ユーザーが既存の所持エントリの枚数を変更した場合, the Collection Tracker shall 変更後の枚数を保存し、一覧表示へ反映する
3. When ユーザーが所持エントリの削除操作を行った場合, the Collection Tracker shall そのエントリを所持コレクションから除去する
4. If ユーザーが所持数として0以下または数値以外の値を入力した場合, then the Collection Tracker shall 入力エラーを表示し、登録・保存操作を行わない
5. The Collection Tracker shall 同一カード名であってもセット・言語・Foil/非Foilのいずれかが異なる場合は、別々の所持エントリとして扱う

### Requirement 3: 所持コレクションの一覧表示・検索閲覧
**Objective:** As a プレイヤー, I want 登録済みの所持コレクションを一覧・検索できる, so that 何をどの版で何枚持っているかを把握できる

#### Acceptance Criteria
1. The Collection Tracker shall 登録済みの所持コレクション全件を、カード名・画像・版情報（セット・言語・Foil/非Foil）・所持枚数を含む形式で一覧表示する
2. When ユーザーが所持コレクション内でカード名による絞り込み検索を実行した場合, the Collection Tracker shall 一致する所持エントリのみを一覧表示する
3. While ネットワーク接続がない状態にある場合, the Collection Tracker shall 端末内に保存済みの所持コレクションの一覧表示および絞り込み検索を利用可能な状態に保つ

### Requirement 4: データのエクスポート・インポート（バックアップ・リストア）
**Objective:** As a プレイヤー, I want 所持コレクションをファイルにエクスポート・インポートできる, so that 端末紛失や機種変更時にもデータを失わずに復元できる

#### Acceptance Criteria
1. When ユーザーがエクスポート操作を実行した場合, the Collection Tracker shall 現在の所持コレクション全件をJSON形式またはCSV形式のファイルとして端末に出力する
2. When ユーザーがインポート操作を実行する場合, the Collection Tracker shall 既存の所持コレクションがインポート内容によって全て置き換えられる旨を事前に警告し、実行前にユーザーの確認を求める
3. When ユーザーがインポートを確認し有効な形式のファイルを選択した場合, the Collection Tracker shall 既存の所持コレクションをファイルの内容で全て置き換える
4. If インポート対象のファイルが不正な形式または破損している場合, then the Collection Tracker shall インポートを中止し、既存データを変更せずにエラー内容をユーザーへ提示する

### Requirement 5: 非公式コンテンツ表示とデータ利用の順守
**Objective:** As a プレイヤー, I want アプリがMagic: The Gatheringの非公式ファンコンテンツであることを認識できる, so that Wizards of the CoastおよびScryfallの利用条件に沿った形でカードデータを利用できる

#### Acceptance Criteria
1. The Collection Tracker shall アプリ内の視認しやすい場所（起動時または設定画面）に、本アプリがWizards of the CoastおよびScryfallの非公式ファンコンテンツである旨を明記する
2. The Collection Tracker shall Scryfallから取得したカード画像を、切り抜き・加工・著作権表示の削除等の改変をせずに表示する
3. The Collection Tracker shall カードデータまたは画像の閲覧に対して課金・会員登録・アンケート回答等の対価を要求しない

### Requirement 6: カードマスターデータの取得・更新
**Objective:** As a プレイヤー, I want カードのマスターデータが最新の状態に保たれる, so that 新しいセットのカードも検索・登録できる

#### Acceptance Criteria
1. When ユーザーがアプリを初めて起動した場合, the Collection Tracker shall カードマスターデータの全件取得を開始し、取得完了までの進捗をユーザーに提示する
2. While カードマスターデータの初回取得が完了していない場合, the Collection Tracker shall カード検索機能を利用不可の状態にし、取得中である旨を表示する
3. When ユーザーがネットワーク接続がある状態でアプリを起動し、かつ前回のマスターデータ取得から24時間以上経過している場合, the Collection Tracker shall 最新のマスターデータが存在するかを確認し、更新がある場合はバックグラウンドで取得する
4. The Collection Tracker shall ユーザーが任意のタイミングでカードマスターデータの更新を手動で実行できる操作を提供する
5. If カードマスターデータの取得または更新に失敗した場合（サーバーエラー・タイムアウト・利用制限による拒否等）, then the Collection Tracker shall エラーを表示し、既存のカードマスターデータを変更せずそのまま利用可能な状態に保つ
6. If カードマスターデータの取得・更新が利用制限により拒否された場合, then the Collection Tracker shall しばらく待ってから再度実行するようユーザーに促すメッセージを表示する
7. The Collection Tracker shall 直近のカードマスターデータ更新日時をユーザーが確認できる形で表示する
