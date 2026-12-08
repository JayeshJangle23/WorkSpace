# WorkSpace server

## Local setup

1. Copy `.env.example` to `.env` and set your PostgreSQL connection and a private `JWT_SECRET`.
2. Start PostgreSQL and Redis.
3. From this folder, run `npx prisma migrate deploy` and `npx prisma generate`.
4. Run `npm install`, then `npm run dev`. The client runs separately from `Client`.

The server checks task deadlines every 15 minutes. Admins can turn reminders on or off and choose the reminder lead time from **Settings**. A reminder is sent once per task, person, reminder type, and due date.

## Chat message caching

Authorized message-history requests are cached in Redis per conversation for 30 seconds. Set `REDIS_URL` or configure `REDIS_HOST`, `REDIS_PORT`, and `REDIS_PASSWORD`. REST and Socket.IO message sends, read-receipt updates, message deletes, group deletes, and member removals invalidate that conversation's cache. When Redis is unavailable, the API continues to read messages from PostgreSQL; it does not return cached messages before checking conversation membership.

## Profile photos

Users can set their own photo from **Settings → My Profile**. Admins can set a photo while creating or editing a user. Photos may be entered as HTTP(S) URLs or uploaded as JPEG, PNG, GIF, or WebP files up to 5 MB. Uploaded files are served under `/uploads/avatars/` and are publicly reachable, so users should only upload images they are comfortable sharing. On Render, avatar URLs use `RENDER_EXTERNAL_URL` unless `BASE_URL` is set to a non-local public origin. The default local `uploads/avatars/` directory is not durable across Render deploys or restarts. For a Render persistent disk mounted at `/var/data`, set `AVATAR_UPLOAD_DIR=/var/data/avatars`; then re-upload any images that were stored only on a developer computer or on an ephemeral instance. For multi-instance deployments, use shared object storage instead.

## Production settings

Set `NODE_ENV=production`, use a randomly generated `JWT_SECRET` of at least 32 characters, and set `CLIENT_ORIGINS` to a comma-separated list of the exact HTTPS origins serving the client (for example, your Vercel deployment URL, without a trailing slash). Production login cookies use `SameSite=None; Secure` so browsers can send them from a separate Vercel site to the Render API; the client must use Axios/Socket.IO credentials. For the most reliable browser support, use custom client and API domains under the same registrable domain, since some browsers block third-party cookies. Keep `.env` private and configure database backups and monitoring for the deployment.

## Tests

Run `npm test` for the server's focused workflow and configuration tests.
