# QR Food Ordering

Node.js, Express, WebSocket and MySQL. Needs Node 18 or later.

## Run locally
1. `npm ci`
2. Load `schema.sql` into MySQL.
3. Copy `.env.example` to `.env` and fill it in.
4. `npm start`

## Host
- Use a host that runs a long-lived Node server with WebSocket support.
- Create a MySQL database and load `schema.sql`. If the host already gives you a database name, delete the `CREATE DATABASE` and `USE` lines and import into that database.
- Build command: `npm ci`. Start command: `npm start`.
- Add the values from `.env.example` as environment variables in the host's dashboard. Set `BASE_URL` to your https address and use a long, random `STAFF_PIN`.
- Table QR codes: set `BASE_URL` in your local `.env` to the live address, then run `npm run qr`.
