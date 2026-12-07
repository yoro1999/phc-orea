# 样品簿

供合作伙伴共同维护商品图片、正式价目和定价建议的轻量工作空间。技术栈为 Next.js、TypeScript、Tailwind CSS 和 Supabase。项目已用指定素材目录初始化 40 件实际商品。采购价以 CNY 计，售价以 AUD 计，空值显示“待定”。

## 本机运行

需要 Node.js 20.19 或以上。

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

打开 [本机工作空间](http://127.0.0.1:3000)。未配置 Supabase 时，随项目提供的图片和商品清单会自动载入。本地编辑保存在当前浏览器，图片上传保存在 IndexedDB。同一浏览器配置文件的标签页可以同步，本地工作区适合预览和验证。

## 只用 Vercel 的共享工作区

1. 在 Vercel 打开 `sample-catalog`，进入 Storage，创建 **Private Blob** 并连接到项目的 Production 环境。连接后 Vercel 会提供服务端变量 `BLOB_READ_WRITE_TOKEN`。
2. 在项目的 Environment Variables 为 Production 添加 `CATALOG_MEMBERS_JSON`。值是一个 JSON 对象，键是小写邮箱，值是为该成员单独生成的至少 16 位随机密码。可用 `openssl rand -hex 16` 为每位成员生成密码。下面仅展示格式，请替换示例值。

   ```json
   {"owner@example.com":"替换成你的独立随机密码","partner@example.com":"替换成伙伴的独立随机密码"}
   ```

3. 在项目目录部署。团队名称和项目名称按实际情况填写。

   ```sh
   npx vercel deploy --prod --project sample-catalog --scope yoro4735-gmailcoms-projects
   ```

4. 用配置的邮箱和密码在电脑、手机登录同一正式网址。初次打开使用随项目提供的 40 件样品。首次保存会建立共享目录。页面在前台约每 4 秒检查一次，切回页面时也会检查。照片、商品版本、建议和修改记录保存在私有 Blob 中。

该模式通过环境变量维护成员。添加或移除邮箱后重新部署，改掉密码也会让该成员之前的登录失效。成员凭据由管理员单独分发。本机模式已录入的价格仍保存在原浏览器，请在切换前导出留底，按需录入共享目录。若之后切换数据库，Blob 中的共享记录也需要单独迁移。

## 配置云端协作

1. 新建 Supabase 项目。在 SQL Editor 对新项目执行 [数据库迁移](supabase/schema.sql)。它会创建商品、推荐和历史表、行级访问策略、私有存储桶及 Realtime 发布配置。
2. 在 SQL Editor 登记首位成员。将下方的邮箱换成实际邮箱。
   ```sql
   insert into public.members (email)
   values (lower('owner@example.com'))
   on conflict do nothing;
   ```
3. 在 Authentication 启用 Email 登录。设置实际部署的 Site URL 和允许的重定向 URL。本机联调时将 `http://127.0.0.1:3000` 加入允许列表。登录支持邮件链接，也兼容使用 `{{ .Token }}` 模板的验证码。为外部合作伙伴配置可投递到其地址的 SMTP。
4. 将 [.env.example](.env.example) 复制为本地的 `.env.local`，填写下方变量。
   - `NEXT_PUBLIC_SUPABASE_URL` 为项目 URL。
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` 为项目的公开客户端密钥。
   - `SUPABASE_SERVICE_ROLE_KEY` 为导入程序专用的服务端密钥，只保存在安全的导入环境。
5. 从本机导入实际素材。所有文件均以只读方式打开。导入脚本递归扫描素材目录，按原始文件 SHA-256 去重，将保持比例的 WebP 副本存入私有桶。重跑会跳过已有记录，保留团队已编辑的名称、价格和图片。
   ```sh
   npm run seed -- --cloud "$HOME/Desktop/样品图及相关辅助工具"
   ```
6. 部署到支持 Next.js Node 运行时且启用 HTTPS 的主机。部署环境只需前两项 Supabase 变量。执行 `npm ci`、`npm run build` 和 `npm run start`，或用主机提供的 Next.js 构建流程。云端从私有存储读取图片，脱离原始本机路径。浏览器在云端模式下无法访问随项目提供的本地样品副本。
7. 首位成员登录后，点“邀请成员”登记合作伙伴邮箱，再把工作空间链接发给对方。对方使用同一邮箱登录。受邀成员权限相同，均可编辑商品、提交及采纳建议、恢复版本和邀请同伴。移除成员时可通过 Supabase SQL Editor 删除其 `public.members` 行，已签发的图片链接将在有效期结束后失效。

首次初始化用了逐张审阅得到的可见特征名称，无法确定的一件使用商品编号。未来可以上传照片、选取相册、拍照或复用已有图片。相册中浏览器无法解码的 HEIC 可先转换为 JPG。导入与批量上传按原始文件内容做精确去重，裁剪或重新编码的图像会产生新指纹。

### 可选的图片命名服务

需要为后续上传提供一键图片命名时，可在部署环境配置 `CATALOG_VISION_URL`（Next.js 服务器可访问的自管 Ollama 地址）和 `CATALOG_VISION_MODEL`（已安装的视觉模型）。成员在编辑区主动点击“根据图片推荐名称”后，应用发送缩小后的图片。已有商品的结果存为独立推荐，可由成员采纳。新增商品的结果预填到名称栏，可继续修改。无法识别时可留空，以商品编号保存。模型名称只作建议，采纳前可核对颜色与款式。参见 [Ollama 视觉文档](https://docs.ollama.com/capabilities/vision)。

## 日常使用

- **商品管理**支持卡片和列表、搜索、排序及批量导入。图片保持原始比例。
- **商品价目表**可直接点击采购价或售价编辑，也可进入商品编辑区提交和采纳推荐。导出使用当前筛选和排序，Excel 内含嵌入缩略图。图片导出超过 60 件时会生成多页 PNG 并打包为 ZIP。
- **修改记录**保留人员、北京时间及修改前后内容。恢复操作会产生新的历史记录。并发编辑通过数据库行锁和版本校验处理，过期版本会被拒绝。
- **PWA**可通过支持安装的浏览器添加到桌面或手机主屏幕。云端编辑、同步及共享数据读取需要联网。

## 验证

```sh
npm run check
npm run test:db
npm run build
npm run start -- --hostname 127.0.0.1
```

在另一终端安装浏览器并运行界面测试。

```sh
npx playwright install chromium webkit
npm run test:browser
TEST_ENGINE=webkit TEST_EVIDENCE=/tmp/catalog-webkit npm run test:browser
```

数据库测试运行同一份迁移，使用模拟身份验证的 PostgreSQL 测试环境，覆盖重复导入、成员与存储权限、推荐采纳、修订冲突和历史恢复。浏览器脚本使用实际样品，覆盖本机双标签同步、刷新持久化、含图附件导出、重复检测及 320–1440px 响应式布局。可设置 `TEST_SOURCE` 指向原始的 `IMG_4833.JPG`，额外验证原图直接上传时会被识别为重复。

云端部署后，用两个不同受邀邮箱在不同设备或隔离会话登录，检查成员访问、图片签名读取、实时刷新和版本冲突。用未受邀邮箱检查目录不可见。需要核验相机权限和 PWA 安装时，在 iOS Safari 与 Android Chrome 上分别试用。
