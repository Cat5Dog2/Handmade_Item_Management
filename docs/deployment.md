# デプロイ手順書（deployment）

## 1. 目的

本書は、ハンドメイド在庫・販売管理アプリのMVPを**ローカル確認から本番反映まで一貫して進めるための手順書**である。  
対象は次の構成とする。

- フロントエンド: Firebase Hosting
- API: Cloud Run
- 認証: Firebase Authentication
- データベース: Firestore
- 画像保存: Cloud Storage
- コンテナ保管 / ビルド: Artifact Registry / Cloud Build

本書は `README.md` の実行概要を、実運用向けにもう一段具体化したものである。

補足:

- 本書は、**ルート `package.json` と各 workspace を含む現行リポジトリ構成**を前提とする

---

## 2. 配置構成

本アプリのデプロイ構成は次のとおりとする。

```text
利用者ブラウザ
  ↓
Firebase Hosting (apps/web/dist)
  ↓  /api は Hosting rewrite 経由
Cloud Run API
  ↓
Firestore
Cloud Storage

認証のみ Firebase Authentication をフロントで利用
```

重要事項:

- フロントから Firestore / Storage へ直接 read/write しない
- 業務データの取得・更新は Cloud Run API 経由に統一する
- フロントからの API 呼び出しは **Firebase Hosting 経由の `/api`** に統一する
- Firebase Authentication はフロントで利用し、取得した ID Token を API に付与する
- API は Firebase Admin SDK でトークン検証を行う

---

## 3. 前提条件

## 3.1 必須アカウント / 権限

少なくとも次を扱える権限が必要である。

- Firebase プロジェクトの管理権限
- Google Cloud プロジェクトの編集権限
- Firestore / Cloud Storage / Firebase Hosting の利用権限
- Cloud Run のデプロイ権限
- Artifact Registry の作成 / 参照権限
- Cloud Build の実行権限

MVPでは個人利用前提のため、**単一の Firebase / GCP プロジェクト**で運用してよい。

## 3.2 ローカル前提

- Node.js LTS
- npm
- Firebase CLI
- Google Cloud CLI (`gcloud`)
- Docker または Cloud Build を使える状態
- Java 実行環境（Firestore Emulator 利用時）

## 3.3 想定するリポジトリ内ファイル

最低限、次がある前提で進める。

```text
AGENTS.md
README.md
.env.example
firebase.json
.firebaserc
package.json
apps/web/package.json
apps/api/package.json
packages/shared/package.json
tsconfig.base.json
firebase/firestore.indexes.json
firebase/firestore.rules
firebase/storage.rules
docs/implementation-notes.md
docs/error-messages.md
```

---

## 4. デプロイ対象の命名方針

MVPでは、次のようなシンプルな命名を推奨する。

| 対象 | 推奨例 |
|---|---|
| Firebase / GCP Project ID | `your-project-id` |
| Cloud Run service | `handmade-sales-api` |
| Artifact Registry repository | `handmade-sales-api` |
| Cloud Run region | `asia-northeast2` |
| Hosting site | default site |

リージョンは利用者が日本前提のため、**`asia-northeast2` を第一候補**とする。

---

## 5. 初回セットアップ

## 5.1 Firebase / GCP プロジェクトを作成する

1. Firebase プロジェクトを作成する
2. 同じプロジェクトで Google Cloud を利用可能にする
3. `.firebaserc` の `default` を実プロジェクトIDへ置き換える

例:

```json
{
  "projects": {
    "default": "your-project-id"
  }
}
```

## 5.2 必要なプロダクトを有効化する

Firebase 側で少なくとも次を有効化する。

- Authentication
- Firestore Database
- Cloud Storage for Firebase
- Firebase Hosting

Google Cloud 側で少なくとも次を有効化する。

- Cloud Run API
- Cloud Build API
- Artifact Registry API

## 5.3 Authentication を設定する

本アプリは**利用者本人のみ**の利用を想定する。demo 環境では、本人のアドレスの代わりに閲覧用アドレスを設定する。
MVPでは新規登録画面を持たないため、Firebase Authentication で以下を事前に行う。

- Email/Password 認証を有効化する
- ログイン用ユーザーを手動作成する
- パスワード再設定メールが送れる状態にする
- API 側の allowlist 用に `APP_OWNER_EMAIL` を決め、環境変数へ設定する
- Anonymous 認証は全環境で無効にする。demo 環境でゲストログインを一時的に使う場合だけ有効化する（9.6.5 参照）
- 利用者自身による新規アカウント作成を無効にする
- demo 環境の閲覧用アカウントは、9.6 の手順で準備する

## 5.4 Firestore / Storage を初期化する

Firestore Database と Cloud Storage バケットを作成する。  
バケットは `.env.example` に合わせ、`FIREBASE_STORAGE_BUCKET` で参照する。

## 5.5 Artifact Registry リポジトリを作成する

Cloud Run に渡す API コンテナを保存するため、Docker リポジトリを1つ作成する。

例:

```bash
gcloud artifacts repositories create handmade-sales-api \
  --repository-format=docker \
  --location=asia-northeast2 \
  --description="Handmade sales API images"
```

---

## 6. 環境変数の整理

## 6.1 ローカル開発用

`.env.example` をコピーして利用する。

```bash
cp .env.example .env
```

実リポジトリでは次のどちらかで運用する。

- ルート `.env`
- ルート `.env` を正本にしつつ、必要なら `apps/api/.env` で API 側だけ上書き

## 6.2 代表的な設定値

### Web 側

- `VITE_API_BASE_URL`
- `VITE_API_PROXY_TARGET`
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_ENABLE_GUEST_LOGIN`（既定は `false`。Cloud Build の `_ENABLE_GUEST_LOGIN` から設定）

### API 側

- `PORT`
- `API_BASE_PATH`
- `APP_OWNER_EMAIL`
- `ENABLE_GUEST_LOGIN`（既定は `false`。Cloud Build の `_ENABLE_GUEST_LOGIN` から設定）
- `CORS_ORIGIN`
- `GOOGLE_CLOUD_PROJECT`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `SIGNED_URL_EXPIRES_MINUTES`
- `IMAGE_MAX_FILE_SIZE_MB`
- `IMAGE_MAX_COUNT_PER_PRODUCT`
- `IMAGE_DISPLAY_MAX_EDGE_PX`
- `IMAGE_THUMB_MAX_EDGE_PX`
- `IMAGE_OUTPUT_FORMAT`
- `IMAGE_DISPLAY_WEBP_QUALITY`
- `IMAGE_THUMB_WEBP_QUALITY`
- `PRODUCT_ID_PREFIX`
- `PRODUCT_ID_DIGITS`
- `PRODUCT_COUNTER_DOCUMENT_PATH`

## 6.3 ローカルだけで使う値

`GOOGLE_APPLICATION_CREDENTIALS` は**ローカル実行時のみ**使う前提とする。  
Cloud Run 本番ではサービスアカウント経由の Application Default Credentials を使うため、通常は不要。

## 6.4 本番反映時の注意

- シークレット値を Git に含めない
- Web 用公開値と API 用秘密値を混在させない
- `VITE_` 付き変数だけをフロントへ渡す
- Cloud Run には必要な値だけを環境変数として設定する

---

## 7. ローカル動作確認

本番反映前に、少なくとも次を通す。

```bash
npm install
npm run lint
npm run typecheck
npm run test
npm run build:web
```

以後、本書では **フロントのビルドコマンドを `npm run build:web` に統一**する。  
リポジトリ側で `npm run build` を全体ビルド用のラッパーとして用意している場合は併用してよいが、運用手順上の正本は `npm run build:web` とする。

## 7.1 Emulator を使う場合

本リポジトリの `firebase.json` では次のポートを前提とする。

- Auth: `9099`
- Firestore: `8081`
- Storage: `9199`
- Hosting: `5000`
- Emulator UI: `4000`

起動例:

```bash
firebase emulators:start --only auth,firestore,storage,hosting
```

補足:

- Firestore Emulator の一般的な既定ポートは `8080` だが、本プロジェクトでは API のローカルポートと衝突しないよう `8081` を採用している
- `singleProjectMode: true` のため、プロジェクトIDは統一する

## 7.2 ローカルAPIの認証

ローカルでも Firebase Authentication のIDトークン検証を行う。  
Web 側でログインし、API呼び出し時に `Authorization: Bearer {idToken}` を送ること。

---

## 8. Firebase リソースの反映

まず rules / indexes を反映する。

```bash
firebase deploy --only firestore:indexes,firestore:rules,storage
```

反映対象:

- `firebase/firestore.indexes.json`
- `firebase/firestore.rules`
- `firebase/storage.rules`

注意:

- `firestore.rules` と `storage.rules` は、クライアントSDKからの直接操作を許可しない設計である
- フロントから直接 Firestore / Storage を触る実装になっていると、この段階で破綻する

---

## 9. API を Cloud Run にデプロイする

## 9.1 前提

API は Node.js + TypeScript + Express をコンテナ化して Cloud Run へ配置する。  
MVPでは Cloud Run 自体は公開エンドポイントとして配置するが、**フロントからの呼び出し先は Firebase Hosting 経由の `/api` に統一**する。アプリケーションレベルでは Firebase ID Token による認証を強制する。

つまり:

- **Cloud Run は公開エンドポイントとして稼働する**
- **ブラウザからの通常アクセスは Hosting rewrite 経由で `/api` に集約する**
- **業務APIとしては認証必須**

という運用にする。

## 9.2 API イメージをビルドする

重要:

- 現在の `apps/api/Dockerfile` は、**リポジトリルートを build context とする前提**で `package*.json`、`apps/*`、`packages/shared` を `COPY` する
- そのため、`apps/api` を単独の source directory にすると build に失敗する
- Cloud Build / Docker / CI のいずれを使う場合も、**build context はリポジトリルート `.`** にする

ローカルでの確認例:

```bash
docker build -f apps/api/Dockerfile -t handmade-sales-api:local .
```

Cloud Build を使う場合も、上記と同等に「root context + `apps/api/Dockerfile`」で build する設定にすること。

## 9.2.1 Cloud Build で API / Web を反映する

本リポジトリでは `cloudbuild.yaml` を使い、次を1つの Cloud Build で実行する。

1. API コンテナを `apps/api/Dockerfile` から build する
2. Artifact Registry へ push する
3. Cloud Run サービス `handmade-sales-api` へ deploy する
4. Web を `npm run build:web` で build する
5. Firebase Hosting へ deploy する

実行例:

```bash
gcloud builds submit \
  --config cloudbuild.yaml \
  --substitutions=_APP_OWNER_EMAIL=your-login-email@example.com,_CORS_ORIGIN=https://your-project-id.web.app,_FIREBASE_PROJECT_ID=your-project-id,_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app,_VITE_FIREBASE_API_KEY=your_firebase_web_api_key,_VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com,_VITE_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app,_VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890,_VITE_FIREBASE_APP_ID=1:1234567890:web:abcdef1234567890
```

stg 環境では、リポジトリルートの `.env.stg` を正本として次のスクリプトを使う。
スクリプトは Cloud Build に必要な substitutions を `.env.stg` から組み立て、Cloud Build 成功後に `npm run seed:demo:stg` を実行する。

PowerShell:

```powershell
.\scripts\deploy\gcloud-builds-submit-stg.ps1
```

実行ポリシーで `.ps1` がブロックされる場合は、対象プロセスだけ一時的に回避して実行する。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy\gcloud-builds-submit-stg.ps1
```

Bash:

```bash
./scripts/deploy/gcloud-builds-submit-stg.sh
```

demo 環境では、リポジトリルートの `.env.demo` を正本として次のスクリプトを使う。
処理内容は stg と同じで、Cloud Build 成功後に demo 環境向けの seed を実行する。
ゲストログインは demo でも既定で無効とする。スクリプトは 1 つの値 `_ENABLE_GUEST_LOGIN` を Cloud Build へ渡し、Web の `VITE_ENABLE_GUEST_LOGIN` と Cloud Run の `ENABLE_GUEST_LOGIN` を必ず同じ設定にする。
有効にできるのは demo 用スクリプトにオプションを付けて実行したときだけで、`.env.demo` の `ENABLE_GUEST_LOGIN` / `VITE_ENABLE_GUEST_LOGIN` は参照しない（9.6.5 参照）。
初回実行前に 9.6.1 の準備を済ませる。

stg / demo / prod のどのスクリプトも、必須項目は対象環境のファイルに書かれた値だけを使う。`FIREBASE_PROJECT_ID` などが対象のファイルにない場合は、ターミナルに別環境の値が残っていても、デプロイを始める前にエラーで止まる。PowerShell 版は処理を子プロセスで行うため、実行後もターミナルの環境変数は変わらない。

PowerShell:

```powershell
.\scripts\deploy\gcloud-builds-submit-demo.ps1
```

実行ポリシーで `.ps1` がブロックされる場合:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy\gcloud-builds-submit-demo.ps1
```

Bash:

```bash
bash ./scripts/deploy/gcloud-builds-submit-demo.sh
```

prod 環境では、リポジトリルートの `.env` を正本として次のスクリプトを使う。
Cloud Build に必要な substitutions を `.env` から組み立て、API / Web の反映のみを実行する。prod では demo seed を投入しない。

PowerShell:

```powershell
.\scripts\deploy\gcloud-builds-submit-prod.ps1
```

実行ポリシーで `.ps1` がブロックされる場合:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy\gcloud-builds-submit-prod.ps1
```

Bash:

```bash
bash ./scripts/deploy/gcloud-builds-submit-prod.sh
```

既存データの補正が必要な場合は、後述の migration 系コマンドを dry-run で確認してから実更新する。
DB migration で環境を分離する場合のみ `.env.prod` を追加し、`--target=prod` では `.env.prod` が `.env` を上書きする。

`GOOGLE_APPLICATION_CREDENTIALS` に指定したサービスアカウント JSON が未配置の場合は、`gcloud auth application-default login` で作成される Application Default Credentials を使用できる。
サービスアカウント JSON を使う場合は、対象 env ファイルの `GOOGLE_APPLICATION_CREDENTIALS` が指すパスへ配置し、秘密鍵を Git に commit しない。

補足:

- `cloudbuild.yaml` の `build-api-image` は、必ずリポジトリルート `.` を build context にする
- `_CLOUD_RUN_SERVICE` を変更する場合は、`firebase.json` の Hosting rewrite の `serviceId` も同じ値へ更新する
- `_CORS_ORIGIN` は Firebase Hosting の公開URLまたはカスタムドメインに合わせる
- Web の API 呼び出し先は本番でも `/api` のままとし、Cloud Run の直接URLを `VITE_API_BASE_URL` にしない
- `APP_OWNER_EMAIL` や Firebase Web SDK の値は環境ごとに substitutions で渡し、固定値を増やさない

## 9.3 Cloud Run へ初回デプロイする

例:

```bash
gcloud run deploy handmade-sales-api \
  --image asia-northeast2-docker.pkg.dev/your-project-id/handmade-sales-api/api:latest \
  --region asia-northeast2 \
  --platform managed \
  --allow-unauthenticated \
  --set-env-vars API_BASE_PATH=/api,APP_OWNER_EMAIL=your-login-email@example.com,CORS_ORIGIN=https://your-project-id.web.app,GOOGLE_CLOUD_PROJECT=your-project-id,FIREBASE_PROJECT_ID=your-project-id,FIREBASE_STORAGE_BUCKET=your-project-id.appspot.com,SIGNED_URL_EXPIRES_MINUTES=60,IMAGE_MAX_FILE_SIZE_MB=10,IMAGE_MAX_COUNT_PER_PRODUCT=10,IMAGE_DISPLAY_MAX_EDGE_PX=2000,IMAGE_THUMB_MAX_EDGE_PX=400,IMAGE_OUTPUT_FORMAT=webp,IMAGE_DISPLAY_WEBP_QUALITY=82,IMAGE_THUMB_WEBP_QUALITY=75,PRODUCT_ID_PREFIX=HM-,PRODUCT_ID_DIGITS=6,PRODUCT_COUNTER_DOCUMENT_PATH=counters/product
```

補足:

- `--allow-unauthenticated` は Hosting rewrite 経由およびヘルスチェック等で到達可能にするためであり、**アプリの業務認証を省略する意味ではない**
- 実際のアクセス制御は API 内の Firebase ID Token 検証で行う
- 単独利用を担保するため、API 内では `APP_OWNER_EMAIL` による allowlist 確認も行う
- `CORS_ORIGIN` は Hosting の公開URLまたはカスタムドメインに合わせる
- Cloud Run のサービスURL自体は運用確認や直接疎通確認に使うが、**Web アプリの `VITE_API_BASE_URL` には使わない**

## 9.4 Cloud Run のサービスアカウント

推奨:

- 専用サービスアカウントを作成する
- Firestore / Storage に必要な最小権限だけを付与する
- デフォルトサービスアカウントへの過剰権限付与を避ける

MVPではまずデプロイ優先で進めてもよいが、本番利用前には専用サービスアカウントへ切り替える。

## 9.5 デプロイ後に確認すること

- Cloud Run の URL が払い出されていること
- `GET /api/health` などのヘルスチェック相当が通ること
- 認証なしで業務APIを叩いた場合、401/403 が返ること
- 認証ありで一覧取得などの主要APIが正常応答すること
- `APP_OWNER_EMAIL` と一致しないユーザーでは 403 になること
- demo 環境で「ゲストとして試す」ボタンが表示されないこと（古い画面が残っている場合は再読み込みする）
- demo 環境で閲覧用アカウントではログインでき、それ以外のアカウントでは 403 になること
- どの環境でも、ゲストログインが無効なら匿名トークンが 403 になること
- Storage signed URL が API レスポンス経由で生成されること

## 9.6 demo 環境の閲覧用アカウント運用

demo 環境は、メールアドレスとパスワードを渡した相手だけが使えるようにする。

- `.env.demo` の `APP_OWNER_EMAIL` に閲覧用アドレスを設定し、API はそのアドレスのアカウントだけを許可する
- 許可できるアドレスは 1 つだけである。複数人に見せる場合は、同じアカウントと同じデータを共有する
- 閲覧用アカウントは読み取り専用ではない。本人アカウントと同じ登録・編集・削除ができる
- ゲストログインは既定で無効である

### 9.6.1 初回準備

デプロイより先に Firebase 側の設定を済ませる。以下はすべて **demo の Firebase プロジェクト**で行う（コンソールの表示名は版によって異なる場合がある）。

1. Authentication の「Sign-in method（ログイン方法）」で「匿名」を無効にする。「メール / パスワード」は有効のままにする
2. Authentication の「Settings（設定）」にあるユーザー操作の項目で、利用者自身による「作成（登録）」と「削除」を無効にする。Firebase コンソールと seed（Admin SDK）からの作成は引き続きできる
3. `.env.demo` を次のように変更する

| 変数 | 設定する値 |
|---|---|
| `APP_OWNER_EMAIL` | 閲覧用アドレス。パスワード再設定メールが届くため、**自分が受信でき、相手に知られてもよいもの**を使う |
| `DEMO_OWNER_PASSWORD` | 必須。閲覧用アカウントの初期パスワード。他で使っていない新しいものを、12 文字以上の英数字で設定する（`#`、引用符、空白は読み込み方が異なるため使わない） |
| `ENABLE_GUEST_LOGIN` / `VITE_ENABLE_GUEST_LOGIN` | 行があれば `false` にする。デプロイスクリプトは参照しないが、実際の動作と食い違わないようにする |

4. demo 用デプロイスクリプトをオプションなしで実行する（9.2.1 参照）
5. 9.5 の demo 環境の項目を確認する

### 9.6.2 閲覧用アカウントが作られる条件

demo 用デプロイスクリプトは、Cloud Build の成功後に seed を実行する。seed は `APP_OWNER_EMAIL` のアカウントを次の条件で作成する。

| 状態 | 動作 |
|---|---|
| アカウントがない | `DEMO_OWNER_PASSWORD` をパスワードにして作成する |
| `.env.demo` に `DEMO_OWNER_PASSWORD` がない | デプロイスクリプトは、デプロイを始める前にエラーで止まる。`npm run seed:demo:demo` の直接実行では、アカウントもない場合にエラーで止まる。どちらも、ターミナルや `.env` にある値は使わない |
| アカウントがある | 何もしない。`DEMO_OWNER_PASSWORD` を変えてもパスワードは変わらず、無効化したアカウントも有効に戻らない |
| `DEMO_SEED_ENABLED=false` が `.env.demo` またはターミナルに設定されている（`.env.demo` に項目がなければ `.env` の値も使われる。直接実行では、どちらにもなければ `apps/api/.env` の値も使われる） | seed 全体を実行しないため、アカウントも作成しない。`npm run seed:demo:demo` の直接実行でも同じ |

- demo では `APP_PASS` を閲覧用アカウントのパスワードに使わない（stg のデプロイスクリプトは、`.env.stg` の `DEMO_OWNER_PASSWORD` が空なら `.env.stg` の `APP_PASS` を使う。stg でも `.env` にあるパスワードは使わない）
- 閲覧用アドレスのアカウントが既にある場合は、パスワード再設定メールで新しいパスワードに変更してから渡す

### 9.6.3 見せる前にデモデータをリセットする

デプロイ時の seed は不足分を補うだけで、変更されたデータを元に戻さない。見せる前に、誰も使っていない状態で次を PowerShell で実行する。Google Cloud の認証が切れている場合は、先に `gcloud auth application-default login` を実行する。

1. seed が無効になっていないことを確認する。無効のまま進めると、削除だけが行われ、データが再投入されない。次のコマンドで `false` が表示された場合、ターミナルか `.env.demo` の設定なら外す。`.env` か `apps/api/.env` だけが `false` なら、それらは変えずに `.env.demo` へ `DEMO_SEED_ENABLED=true` を書く

```powershell
$env:DEMO_SEED_ENABLED; Get-Item .env, apps/api/.env, .env.demo -ErrorAction SilentlyContinue | Select-String -Pattern '^\s*DEMO_SEED_ENABLED\s*='
```

2. dry-run で対象を確認する。`project=` が demo のプロジェクト ID であることと、`skippedUnsafe` の件数を見る

```powershell
npm run reset:demo-seed:demo -- --dry-run
```

3. 削除して seed を再投入する。最後に `Firestore seed finished` と表示されることを確認する

```powershell
$env:DEMO_SEED_RESET_DEMO_CONFIRM = (Select-String -Path .env.demo -Pattern '^FIREBASE_PROJECT_ID=(.+)$').Matches[0].Groups[1].Value
$env:DEMO_SEED_DEMO_CONFIRM = $env:DEMO_SEED_RESET_DEMO_CONFIRM
npm run reset:demo-seed:demo -- --execute
npm run seed:demo:demo
```

4. 閲覧用アカウントでログインし、一覧とダッシュボードの表示を確認する

このコマンドが削除するのは seed が作ったデータだけである。次のものは残るため、不要なら Firebase コンソールでプロジェクトが demo であることを確認してから手動で削除する。

- 利用者が追加した商品、顧客、タスク、カテゴリ、タグ
- 名称が変更された seed データ（`skippedUnsafe` に数えられ、seed でも上書きされない）
- アップロードされた画像（Cloud Storage）
- `operationLogs` と `counters`（`counters` は採番に使うため削除しない）

### 9.6.4 見せ終わった後

次のどちらかを行う。

- パスワードを変更する: ログイン画面の「パスワード再設定」または Firebase コンソールから再設定メールを送り、新しいパスワードにする。次に見せる相手には新しいパスワードを渡す
- アカウントを無効化する: Firebase コンソールの Authentication の「Users（ユーザー）」で無効にする。次に見せるときに有効へ戻し、パスワードも変更する

注意:

- **アカウントは削除しない**。API はメールアドレスの一致で許可を判定するため、削除すると、同じアドレスで第三者に再登録されるおそれがある
- `.env.demo` の `DEMO_OWNER_PASSWORD` も新しい値に変えておく。渡したパスワードを残すと、次に seed がアカウントを作成するときに再び使われる
- ログイン済みの端末には、反映まで最大 1 時間かかる

すぐに止める場合は、上のどちらかを行ったうえで、次の手順で再デプロイする。

1. `.env.demo` の `APP_OWNER_EMAIL` を、相手に渡していない自分のアドレスに変える
2. 同時に `DEMO_OWNER_PASSWORD` を、これまで渡したことのない新しい値に変える。古い値のままだと、変更先のアカウントが以前のパスワードで作成される
3. 変更先のアカウントが既にある場合は、そのパスワードを誰にも渡していないことを確認する。seed は既存アカウントのパスワードを変更しない
4. demo 用デプロイスクリプトをオプションなしで実行する

### 9.6.5 ゲストログインを一時的に有効にする場合

通常は使わない。有効にすると、URL を知っている人は誰でも demo 環境を操作できる。

1. demo の Firebase プロジェクトで「匿名」と、利用者自身による「作成（登録）」を有効にする
2. オプションを付けてデプロイする

```powershell
.\scripts\deploy\gcloud-builds-submit-demo.ps1 -EnableGuestLogin
```

```bash
bash ./scripts/deploy/gcloud-builds-submit-demo.sh --enable-guest-login
```

3. 終わったら、オプションなしで再デプロイし、1 の設定を無効に戻す

オプションの指定は次回のデプロイに引き継がれない。stg / prod 用スクリプトで指定した場合や、未対応のオプションを付けた場合は、デプロイを始める前にエラーで止まる。

---

## 10. Web を Firebase Hosting にデプロイする

## 10.1 Web 用環境変数を本番値に切り替える

少なくとも次を本番値へ置き換える。

- `VITE_API_BASE_URL=/api`
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

## 10.2 フロントをビルドする

```bash
npm run build:web
```

ビルド成果物は `firebase.json` の設定どおり、`apps/web/dist` に出力される前提とする。

## 10.3 Hosting へデプロイする

```bash
firebase deploy --only hosting
```

`firebase.json` では少なくとも次の2系統の rewrite が必要である。

- SPA 画面用: 深いURLでも `/index.html` に rewrite する
- API 用: `/api/**` を Cloud Run サービスへ rewrite する

これにより、ブラウザからは同一オリジンの `/api` として API を呼び出せる。

## 10.4 デプロイ後に確認すること

- Hosting の公開URLにアクセスできること
- ログイン画面が表示されること
- ログイン成功後にダッシュボードへ遷移すること
- 商品一覧 / 詳細 / 編集 / 画像操作 / カテゴリ / タグ / タスク / QR の主要画面が動くこと
- API 呼び出し先が同一オリジンの `/api` になっていること
- `firebase.json` の `/api/**` rewrite が意図した Cloud Run サービスを向いていること

---

## 11. 本番公開時の確認チェックリスト

公開前に最低限、次を確認する。

### 11.1 認証

- Email/Password ログインができる
- 未ログイン時に保護画面へ直接入れない
- ログアウトできる
- パスワード再設定メールが送れる

### 11.2 商品管理

- 商品登録ができる
- `HM-000001` 形式で採番される
- 商品編集ができる
- 論理削除ができる
- 論理削除済み商品が通常一覧・通常詳細から見えない

### 11.3 画像

- JPEG / PNG / WebP を受け付ける
- WebP 変換後に保存される
- `products/{productId}/display/{imageId}.webp`
- `products/{productId}/thumb/{imageId}.webp`
  の保存パス規約に従っている
- 期限付きURLで表示される

### 11.4 顧客管理

- 顧客登録 / 編集 / アーカイブができる
- 顧客IDが `cus_000001` 形式で採番される
- アーカイブ済み顧客が通常一覧と購入者候補から除外される
- 商品編集で販売済商品の購入者を任意に紐付けできる
- 顧客別購入履歴が `products.status=sold` と `soldCustomerId` から表示される

### 11.5 QR販売更新

- 委託販売 / マルシェ / 在庫中のみ販売済更新できる
- 販売済は重複更新されない
- 制作中 / 制作済はQR販売更新不可になる
- 購入者未選択でも販売済更新できる
- 購入者指定時は `soldCustomerId` / `soldCustomerNameSnapshot` が更新される

### 11.6 運用基本

- Cloud Run ログで主要エラーを追跡できる
- operationLogs に主要イベントが残る
- CORS 設定が本番ドメインと一致している

---

## 12. 更新デプロイ手順

日常的な更新は次の順でよい。

1. 実装変更
2. `lint` / `typecheck` / `test` / `build:web` 実行
3. 必要なら `firebase deploy --only firestore:indexes,firestore:rules,storage`
4. API イメージ再ビルド
5. Cloud Run に新リビジョンをデプロイ
6. Web を再ビルド
7. `firebase deploy --only hosting`
8. 動作確認

API 契約変更を含む場合は、**先に API を更新し、その後フロントを反映**する。

---

## 13. ロールバック方針

MVPでは高度な自動化は行わず、まずは手動ロールバック前提とする。

### 13.1 Hosting

- 前回ビルド成果物に戻して再デプロイする
- 重大障害時は直前の安定コミットで `build:web` → `firebase deploy --only hosting` を実施する

### 13.2 Cloud Run

- 直前の安定コンテナイメージを再デプロイする
- または Cloud Run の既存リビジョンへトラフィックを戻す

### 13.3 rules / indexes

- Git 管理している安定版 JSON / rules を再デプロイする

---

## 14. セキュリティ上の注意

- サービスアカウント JSON をリポジトリに置かない
- 本番シークレットを `.env.example` に書かない
- フロントに秘密値を埋め込まない
- Cloud Run では最小権限サービスアカウントを使う
- Firestore / Storage は API 経由前提のため、クライアント直接アクセス設計に戻さない

---

## 15. この文書の対象外

次は別文書で定義する。

- Firestore / Cloud Storage のバックアップ / 復旧手順
- Cloud Logging / Error Reporting の詳細運用
- CI/CD パイプライン自動化
- 複数環境（stg / prod）の厳密分離
- カスタムドメイン運用

バックアップ / 復旧については、別途 `docs/backup-and-restore.md` で定義する。

---

## 16. 最小実行コマンドまとめ

### Firebase ルール / インデックス反映

```bash
firebase deploy --only firestore:indexes,firestore:rules,storage
```

### Emulator 起動

```bash
firebase emulators:start --only auth,firestore,storage,hosting
```

### API ビルド & push

```bash
docker build -f apps/api/Dockerfile \
  -t asia-northeast2-docker.pkg.dev/your-project-id/handmade-sales-api/api:latest \
  .
```

### Cloud Build で API / Web 反映

```bash
gcloud builds submit --config cloudbuild.yaml --substitutions=_APP_OWNER_EMAIL=your-login-email@example.com,_CORS_ORIGIN=https://your-project-id.web.app,_FIREBASE_PROJECT_ID=your-project-id,_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app,_VITE_FIREBASE_API_KEY=your_firebase_web_api_key,_VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com,_VITE_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app,_VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890,_VITE_FIREBASE_APP_ID=1:1234567890:web:abcdef1234567890
```

### stg Cloud Build / seed スクリプト

```powershell
.\scripts\deploy\gcloud-builds-submit-stg.ps1
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy\gcloud-builds-submit-stg.ps1
```

```bash
./scripts/deploy/gcloud-builds-submit-stg.sh
```

### demo Cloud Build / seed スクリプト

```powershell
.\scripts\deploy\gcloud-builds-submit-demo.ps1
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy\gcloud-builds-submit-demo.ps1
```

```bash
bash ./scripts/deploy/gcloud-builds-submit-demo.sh
```

### prod Cloud Build スクリプト

```powershell
.\scripts\deploy\gcloud-builds-submit-prod.ps1
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy\gcloud-builds-submit-prod.ps1
```

```bash
bash ./scripts/deploy/gcloud-builds-submit-prod.sh
```

### demo seed リセットコマンド

既存 Firestore に投入済みの demo seed を削除してから再投入する場合に使う。
削除対象は demo seed が生成する固定 ID と demo 名称を持つ Firestore ドキュメントのみとし、`counters` は採番保護のため削除しない。
Storage 画像は demo seed では作成していないため、このコマンドでは扱わない。
既定は dry-run で、実削除時のみ確認用環境変数を設定する。

#### stg dry-run

```powershell
npm run reset:demo-seed:stg -- --dry-run
```

#### stg 実削除して seed 再投入

```powershell
$env:DEMO_SEED_RESET_STG_CONFIRM = (Select-String -Path .env.stg -Pattern '^FIREBASE_PROJECT_ID=(.+)$').Matches[0].Groups[1].Value
$env:DEMO_SEED_STG_CONFIRM = $env:DEMO_SEED_RESET_STG_CONFIRM
npm run reset:demo-seed:stg -- --execute
npm run seed:demo:stg
```

#### demo dry-run

```powershell
npm run reset:demo-seed:demo -- --dry-run
```

#### demo 実削除して seed 再投入

事前の確認、リセットで残るデータ、再投入後の確認は 9.6.3 を参照する。

```powershell
$env:DEMO_SEED_RESET_DEMO_CONFIRM = (Select-String -Path .env.demo -Pattern '^FIREBASE_PROJECT_ID=(.+)$').Matches[0].Groups[1].Value
$env:DEMO_SEED_DEMO_CONFIRM = $env:DEMO_SEED_RESET_DEMO_CONFIRM
npm run reset:demo-seed:demo -- --execute
npm run seed:demo:demo
```

### 商品ステータス移行コマンド

`beforeProduction` は `inProduction`、`onDisplay` は `consignmentSale` へ更新する。
既定は dry-run で、実更新時のみ確認用環境変数を設定する。
対象環境は、実行するたびに `--target` で指定する。`--target` がない場合は、ターミナルの環境変数 `PRODUCT_STATUS_MIGRATION_TARGET` を使う。どちらも未指定なら `emulator` として扱い、エミュレーターの設定がなければエラーで止まる。環境ファイルに書いた `PRODUCT_STATUS_MIGRATION_TARGET` は使わない。

#### stg dry-run

```powershell
npm run migrate:product-statuses -- --target=stg --dry-run
```

#### stg 実更新

```powershell
$env:PRODUCT_STATUS_MIGRATION_STG_CONFIRM = (Select-String -Path .env.stg -Pattern '^FIREBASE_PROJECT_ID=(.+)$').Matches[0].Groups[1].Value
npm run migrate:product-statuses -- --target=stg --execute
```

#### demo dry-run

```powershell
npm run migrate:product-statuses -- --target=demo --dry-run
```

#### demo 実更新

```powershell
$env:PRODUCT_STATUS_MIGRATION_DEMO_CONFIRM = (Select-String -Path .env.demo -Pattern '^FIREBASE_PROJECT_ID=(.+)$').Matches[0].Groups[1].Value
npm run migrate:product-statuses -- --target=demo --execute
```

#### prod dry-run

```powershell
npm run migrate:product-statuses -- --target=prod --dry-run
```

#### prod 実更新

本番DBへの実更新前に、dry-run の `matched` と対象商品IDを確認する。

ルート `.env` を本番正本にしている場合:

```powershell
$env:PRODUCT_STATUS_MIGRATION_PROD_CONFIRM = (Select-String -Path .env -Pattern '^FIREBASE_PROJECT_ID=(.+)$').Matches[0].Groups[1].Value
npm run migrate:product-statuses -- --target=prod --execute
```

`.env.prod` で本番値を分ける場合:

```powershell
$env:PRODUCT_STATUS_MIGRATION_PROD_CONFIRM = (Select-String -Path .env.prod -Pattern '^FIREBASE_PROJECT_ID=(.+)$').Matches[0].Groups[1].Value
npm run migrate:product-statuses -- --target=prod --execute
```

### Cloud Run デプロイ

```bash
gcloud run deploy handmade-sales-api \
  --image asia-northeast2-docker.pkg.dev/your-project-id/handmade-sales-api/api:latest \
  --region asia-northeast2 \
  --platform managed \
  --allow-unauthenticated \
  --set-env-vars API_BASE_PATH=/api,APP_OWNER_EMAIL=your-login-email@example.com,CORS_ORIGIN=https://your-project-id.web.app,GOOGLE_CLOUD_PROJECT=your-project-id,FIREBASE_PROJECT_ID=your-project-id,FIREBASE_STORAGE_BUCKET=your-project-id.appspot.com,SIGNED_URL_EXPIRES_MINUTES=60,IMAGE_MAX_FILE_SIZE_MB=10,IMAGE_MAX_COUNT_PER_PRODUCT=10,IMAGE_DISPLAY_MAX_EDGE_PX=2000,IMAGE_THUMB_MAX_EDGE_PX=400,IMAGE_OUTPUT_FORMAT=webp,IMAGE_DISPLAY_WEBP_QUALITY=82,IMAGE_THUMB_WEBP_QUALITY=75,PRODUCT_ID_PREFIX=HM-,PRODUCT_ID_DIGITS=6,PRODUCT_COUNTER_DOCUMENT_PATH=counters/product
```

### Web ビルド

```bash
npm run build:web
```

### Hosting デプロイ

```bash
firebase deploy --only hosting
```
