# Setup giải Jungle từ A đến Z

Nhánh **`event/jungle`** tách từ `codebase-v1` (bản sản phẩm, không gắn với giải nào). Mỗi giải chạy trên **bộ hạ tầng
riêng**, để dữ liệu, tài khoản giám khảo và ảnh của Jungle không lẫn với HipHop Xứ Trà (`main`) hay sản phẩm CTBattle (`codebase-v1`):

| Thành phần | HipHop Xứ Trà | Sản phẩm CTBattle (`codebase-v1`) | **Jungle (`event/jungle`)** |
|---|---|---|---|
| Firebase project (Firestore + Auth) | project riêng | `bars20` | **project mới**, vd `jungle-2026` |
| Kho ảnh Cloudflare R2 + Worker | riêng | `bars20-media` | **`<project-id>-media`** |
| Vercel project | project hiện tại | tắt deploy | **project Vercel mới**, production branch `event/jungle` |
| Tên, năm, slogan, logo | — | `.env.example` | **`.env.production`** trên nhánh này |

Trong tài liệu này `jungle-2026` là ví dụ; thay bằng **Project ID thật** bạn tạo ở bước 3.

Cần có: Node.js 20+, **bun** (`npm install -g bun`), Git Bash, tài khoản Google (Firebase), Cloudflare, Vercel
(đã nối GitHub `GrowthZ/hiphopxutra-app`). JDK 21 nếu muốn chạy `bun run test:e2e`.

---

## A. Lấy nhánh

```bash
git fetch origin
git checkout event/jungle
bun install
```

Sửa code chung (lỗi, tính năng) thì làm trên `codebase-v1` rồi kéo về (mục M). Chỉ cấu hình riêng của Jungle mới
commit thẳng vào `event/jungle`.

## B. Thông tin giải (tên, năm, slogan, logo)

Sửa **`.env.production`** (đã commit, chỉ chứa giá trị công khai):

```
VITE_EVENT_NAME="Jungle"
VITE_EVENT_EDITION="2026"
VITE_EVENT_TAGLINE="Breaking 1vs1"
VITE_EVENT_HASHTAG="#Jungle2026"
VITE_EVENT_LOGO_URL="/media/logo-jungle.png"
VITE_EVENT_BACKDROP_URL="/media/led-background.png"
```

- Logo: chép file PNG/SVG nền trong suốt vào `public/media/` rồi ghi đường dẫn như trên. Để trống thì màn hình hiện
  tên giải dạng chữ.
- Ảnh nền LED (`VITE_EVENT_BACKDROP_URL`): ảnh nằm sau màn battle (16:9 và vòm), màn Prelim LED và sơ đồ nhánh đấu
  nền tối; ảnh được phóng cho phủ kín màn, phần thừa bị cắt. Để trống thì dùng nền gradient có sẵn.
- Dòng nào để trống thì ẩn đi.
- `bun run dev` **không** đọc `.env.production`: chép các dòng này vào `.env.local` (không commit) để xem khi chạy máy.

Commit: `git add .env.production public/media && git commit -m "chore: Jungle branding"`.

## B2. Thể thức thi đấu Jungle

Thể thức nằm trong code (`src/domain/format.ts`, bộ `JUNGLE`), không sửa trên app. Nhánh này chọn nó bằng một dòng
trong **`.env.production`** (đã có sẵn):

```
VITE_TOURNAMENT_FORMAT="jungle"
```

Không có dòng này (hoặc giá trị lạ) thì app chạy thể thức Xứ Trà. Khi chạy máy (`bun run dev`), chép dòng này vào
`.env.local`; khi nạp dữ liệu mẫu bằng script thì đặt biến trước lệnh: `VITE_TOURNAMENT_FORMAT=jungle bun run db seed battle --dev`.

**Bộ `JUNGLE` gồm:**

| Mục | Jungle |
|---|---|
| Hạng mục | Newbie, Pro (mỗi dancer chỉ đăng ký 1 hạng mục) |
| Giám khảo | **5 GK** (GK 01 – GK 05). Màn đăng nhập, tạo tài khoản, LED chỉ hiện 5 GK |
| Prelim | **1 sàn**, không chia bảng A/B: cả 5 GK chấm mọi thí sinh, thang 100/GK, **tối đa 500** |
| Vào vòng trong | **Top 16** mỗi hạng mục. Đồng điểm ở ngưỡng 16: cả 5 GK chấm tie-break, vẫn hoà thì BGK chọn |
| Top 16 | **1vs1 trong từng hạng mục, 1 round**. Cặp đấu theo hạng: 1 gặp 16, 2 gặp 15 … |
| Ghép đội | 8 Newbie thắng + 8 Pro thắng → **8 đội, mỗi đội 1 Newbie + 1 Pro** (màn Bốc thăm) |
| Từ Top 8 | **2vs2** loại trực tiếp: Top 8 **2 round**, Bán kết **2 round**, Chung kết **3 round** |
| Phiếu chấm | **Đỏ / Xanh / Hoà** (Hoà màu vàng) |

**Luật thắng thua:**

- Một round: bên nhiều phiếu hơn thắng; phiếu Hoà không tính cho ai; số phiếu Đỏ bằng Xanh → **round hoà**.
  Ví dụ 4 Đỏ, 3 Xanh, 2 Hoà → Đỏ thắng round.
- Một trận: bên thắng nhiều round hơn thắng; round hoà không tính cho ai (Đỏ thắng 1 round, round kia hoà → Đỏ thắng).
  Hai bên bằng số round thắng → thêm **1 round tie-break**.
- Round tie-break **không có nút Hoà**. Nếu tie-break vẫn bằng phiếu (thiếu một GK), app không cho công bố và báo
  chờ giám khảo chấm đủ.

**Ghép đội (`/admin/boc-tham`):** mở khi cả hai nhánh Top 16 đã có đủ người thắng. Các ô mặc định để trống. Admin
kéo tên từ danh sách người thắng vào ô (Newbie vào ô Newbie, Pro vào ô Pro) hoặc chọn trong danh sách, hoặc bấm
**Ghép ngẫu nhiên** để điền các ô còn trống. Đủ 8 đội mới lưu được; lưu xong app tạo nhánh 2vs2 Top 8 (Đội 01 gặp
Đội 02, Đội 03 gặp Đội 04 …). Ai bỏ cuộc trước khi bốc thăm thì BTC quyết tại chỗ: admin chọn người thay vào ô, hoặc dùng
**Sự cố trận** ở màn Nhánh đấu.

**Màn hình:** nhánh đấu (`/admin/nhanh-dau`, `/ket-qua/so-do`, LED) có 3 tab: **Newbie 1vs1**, **Pro 1vs1**,
**2vs2**. Trên `/admin/led`, cảnh "Sơ đồ knockout" chọn được cả nhánh 2vs2. Link sơ đồ mở thẳng nhánh 2vs2:
`/ket-qua/so-do?hang-muc=doi`.

**Kiểm tra trước ngày thi** (sau mục K):

1. `/admin` → **Nhánh đấu**: dòng "Thể thức" phải ghi `Newbie 1vs1 1 Round · Pro 1vs1 1 Round · 2vs2 2/2/3 Round · 5
   Giám khảo chấm · có phiếu Hoà`. Ghi "9 Giám khảo" là bản build thiếu `VITE_TOURNAMENT_FORMAT` (xem lại
   `.env.production` hoặc biến môi trường trên Vercel).
2. Tổng duyệt (mục L) đi qua các giai đoạn `battle` (Top 16 chưa đấu), `tu-ket` (đã ghép 8 đội, sắp Top 8),
   `ban-ket`, `chung-ket`. Trên điện thoại giám khảo phải thấy nút **Hoà** màu vàng ở round thường và không thấy ở
   tie-break.
3. Sau khi đổi `firestore.rules` (có phiếu `draw`, Prelim 1 sàn): `bun run deploy:rules`.

Đổi thể thức (số người vào vòng trong, số round …) là sửa `JUNGLE` trong `src/domain/format.ts` trên
`codebase-v1`, chạy `bun run test`, rồi merge sang nhánh này.

## C. Tạo Firebase project

1. <https://console.firebase.google.com> → **Add project** → đặt tên, vd `Jungle 2026`. Ghi lại **Project ID**
   (vd `jungle-2026`; ID không đổi được về sau). Google Analytics: tắt (app không dùng).
2. Nâng gói **Blaze** (trả theo dùng, có thể đặt budget alert). Gói Spark miễn phí chỉ có 50.000 lượt đọc/ngày,
   ngày thi có LED + 9 giám khảo + khán giả là dễ hết.
3. ⚙️ **Project settings → General → Your apps → Web (`</>`)** → đặt tên `web` → **Register app**
   (không cần Firebase Hosting). Giữ trang có đoạn `firebaseConfig` để dùng ở bước D.

## D. Trỏ code sang project mới

Trong Git Bash, ở thư mục dự án (thay `jungle-2026` bằng Project ID thật):

```bash
git grep -l bars20 -- . ':!docs/jungle-setup.md' | xargs sed -i 's/bars20/jungle-2026/g'
git grep bars20 -- . ':!docs/jungle-setup.md'     # phải không còn dòng nào
```

(Loại chính file hướng dẫn này ra, vì nó nhắc tới `bars20` để giải thích.)

Lệnh này đổi một lượt: `.firebaserc`, project emulator (`demo-jungle-2026`), tên miền đăng nhập ảo của giám khảo/BTC/MC
(`gk-N@giamkhao.jungle-2026.firebaseapp.com`…), `firestore.rules`, Worker ảnh, script `db`, e2e và tài liệu.

Sau đó mở **`src/services/firebase.config.json`** và chép 3 giá trị từ `firebaseConfig` ở bước C.3:
`apiKey`, `appId`, `messagingSenderId`. Kiểm tra `projectId`, `authDomain`, `storageBucket` khớp với Console
(project mới thường là `<id>.firebasestorage.app`).

```bash
bash scripts/check.sh    # type check + unit test + build
git commit -am "chore: Jungle runs on Firebase project jungle-2026"
```

> `apiKey` của web app không phải khoá bí mật (nó nằm trong bundle). Quyền truy cập do `firestore.rules` quyết định.

## E. Bật Firestore, đăng nhập, rules

1. Console → **Firestore Database → Create database** → vị trí `asia-southeast1` (Singapore) → chế độ **Production**.
2. **Authentication → Get started → Sign-in method**, bật cả 3:
   - **Google** (admin đăng nhập `/admin`),
   - **Email/Password** (giám khảo, MC, tài khoản BTC),
   - **Anonymous** (máy LED báo online).
3. Đẩy rules:
   ```bash
   bunx firebase login        # tài khoản Google có quyền trên project mới
   bun run deploy:rules
   ```

## F. Khoá service account và admin đầu tiên

1. ⚙️ **Project settings → Service accounts → Generate new private key**.
2. Lưu thành **`secrets/service-account.jungle-2026.json`** (thư mục `secrets/` không bị commit; script từ chối khoá
   của project khác). Không gửi khoá qua chat/email.
3. Thêm admin:
   ```bash
   bun run db admin:add ten@gmail.com "Tên"
   bun run db admin:list
   ```

## G. Kho ảnh Cloudflare R2 + Worker

1. Cloudflare Dashboard → **R2 → Create bucket** tên **`jungle-2026-media`** (đúng `bucket_name` trong
   `worker/wrangler.toml`), để private.
2. Deploy Worker:
   ```bash
   cd worker
   npx wrangler login
   npx wrangler deploy
   ```
   Ghi lại link in ra, dạng `https://jungle-2026-media.<tài-khoản>.workers.dev`.
3. **Nên** gắn tên miền riêng (Workers → `jungle-2026-media` → Settings → Domains & Routes → Custom domain, vd
   `anh.jungle.vn`): cache CDN chỉ chạy trên tên miền riêng.
4. Ghi `VITE_MEDIA_URL=<link Worker>` vào `.env.local` (cho `bun run dev`). Trên Vercel đặt ở bước H.

`ALLOWED_ORIGINS` (trang được tải ảnh lên) điền ở bước I, khi đã có domain web.

## H. Vercel project riêng cho Jungle

1. <https://vercel.com/new> → **Import** repo `GrowthZ/hiphopxutra-app` → đặt tên, vd `jungle`. Framework, lệnh build,
   thư mục `dist` lấy từ `vercel.json`, không cần chỉnh.
2. **Environment Variables**: `VITE_MEDIA_URL` = link Worker (Production + Preview). Muốn đổi tên/logo không cần commit
   thì thêm `VITE_EVENT_*` ở đây; giá trị Vercel thắng `.env.production`.
3. Deploy, rồi **Settings → Git → Production Branch** = `event/jungle`.
4. Hai project Vercel cùng nối một repo nên mỗi push sẽ build ở cả hai. Chặn bằng **Settings → Git → Ignored Build Step**
   (chọn *Custom*):
   - Project **Jungle** (chỉ build nhánh Jungle):
     ```bash
     if [ "$VERCEL_GIT_COMMIT_REF" = "event/jungle" ]; then exit 1; else exit 0; fi
     ```
   - Project **HipHop Xứ Trà** (bỏ qua nhánh Jungle):
     ```bash
     if [ "$VERCEL_GIT_COMMIT_REF" = "event/jungle" ]; then exit 0; else exit 1; fi
     ```
   (exit 0 = bỏ qua build, exit 1 = build.)
5. Tên miền riêng (tuỳ chọn): Settings → Domains → thêm, vd `jungle.vn`, trỏ DNS theo hướng dẫn của Vercel.
6. Đẩy nhánh lên để Vercel build:
   ```bash
   git push -u origin event/jungle
   ```

## I. Cho phép domain

1. Firebase Console → **Authentication → Settings → Authorized domains → Add domain**: domain Vercel
   (`jungle.vercel.app` hoặc tên Vercel cấp) và domain riêng. Thiếu bước này đăng nhập Google báo
   `auth/unauthorized-domain`.
2. `worker/wrangler.toml` → `ALLOWED_ORIGINS = "https://jungle.vercel.app,https://jungle.vn"` →
   `cd worker && npx wrangler deploy` → commit `wrangler.toml`.

## J. Đồng bộ Google Sheets (nếu dùng)

Admin đăng nhập Google kèm quyền Sheets, nên project mới cần:

1. <https://console.cloud.google.com/apis/library/sheets.googleapis.com> → chọn project `jungle-2026` → **Enable**.
2. **APIs & Services → OAuth consent screen**: điền tên app, email hỗ trợ. Khi app còn ở chế độ *Testing*, thêm email
   các admin vào **Test users**, nếu không Google chặn quyền Sheets.
3. `/admin/cai-dat/google-sheets` → dán link Sheet của Jungle.

## K. Lần đầu vào app và tạo tài khoản

1. Mở `https://<domain>/admin`, đăng nhập Google bằng email ở bước F. Lần đầu vào, app tự đẩy dữ liệu khởi tạo lên Firestore.
2. **Người dùng BTC**: tạo tài khoản bàn check-in, người cập nhật ảnh thí sinh…
3. **`/admin/cai-dat/giam-khao`** → **Tạo tài khoản còn thiếu**, nhập tên + ảnh giám khảo. Mỗi giám khảo nhận PIN 6 số.
4. Tài khoản **MC** nếu dùng màn `/mc`.
5. Nhập thí sinh: file TSV/CSV từ Google Sheet (cột *Tên thi đấu*, *Hạng mục*; xem `docs/firebase-setup.md` mục 4):
   ```bash
   bun run db backup
   bun run db dancer:import thi-sinh.tsv
   ```
   hoặc đăng ký/check-in ngay trên app (`/admin/check-in`).

## L. Tổng duyệt và ngày thi

1. **Tổng duyệt** `/admin/cai-dat/tong-duyet`: tạo dữ liệu mẫu, bật chế độ tổng duyệt, chạy thử đủ các màn:
   giám khảo chấm trên đúng điện thoại sẽ dùng, `/led` trên máy nối LED, `/mc`, `/admin/check-in`, `/ket-qua`.
   Xong thì **Tắt, về giải thật** và **Xoá dữ liệu mẫu**.
2. **Màn LED** của venue Jungle: đo lại kích thước màn và chỉnh tham số trên link `/led` (`cot`, `module`, `che`,
   `lech`, `luoi=1`), xem `HUONG-DAN-CHAY.md` mục 0c. Màn 16:9 thường thì dùng `/led` không tham số.
3. Checklist trước ngày thi: `docs/firebase-setup.md` mục 8 (rules đã deploy, đủ admin, 5 giám khảo đã có PIN,
   `/admin/led` báo "LED đang online").
4. Trong ngày: `bun run db backup` sau mỗi vòng. Kịch bản điều hành: `docs/kich-ban-giai-dau.md`.

## M. Cập nhật code và sau giải

- Kéo bản sửa mới của sản phẩm về Jungle:
  ```bash
  git checkout event/jungle
  git merge codebase-v1
  ```
  Nếu xung đột ở dòng có tên project: giữ `jungle-2026`. Rồi `bash scripts/check.sh`, push; nếu `firestore.rules` đổi
  thì `bun run deploy:rules`.
- Sửa lỗi gấp ngay trên `event/jungle` trong ngày thi thì sau đó `git cherry-pick` commit đó sang `codebase-v1`
  (bỏ phần cấu hình riêng của Jungle).
- Sau giải: `bun run db backup`, cất file sao lưu (có tên thí sinh, không commit). Giữ nhánh và project để tra lại kết quả.

## Lỗi thường gặp

Xem bảng lỗi trong `HUONG-DAN-CHAY.md` và `docs/firebase-setup.md` mục 10. Riêng khi dựng giải mới:

| Lỗi | Nguyên nhân |
|---|---|
| Banner đỏ "Lỗi đồng bộ dữ liệu", `/admin` không vào được | Chưa tạo Firestore hoặc chưa `deploy:rules` (bước E) |
| App vẫn ghi vào `bars20` | Bước D chưa chạy, hoặc chưa sửa `firebase.config.json` |
| `bun run db` báo khoá của project khác | Tên file khoá phải là `service-account.<project-id>.json` của project Jungle (bước F) |
| Giám khảo báo "Sai mã PIN" | Tài khoản tạo trước khi đổi project: tạo lại ở `/admin/cai-dat/giam-khao` |
| Tải ảnh báo lỗi CORS / bị từ chối | Domain chưa có trong `ALLOWED_ORIGINS`, hoặc chưa deploy lại Worker (bước I) |
| Màn hình vẫn hiện tên giải cũ | `.env.production` chưa sửa, hoặc biến `VITE_EVENT_*` trên Vercel đang ghi đè; build lại |
