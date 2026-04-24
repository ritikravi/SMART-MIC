# MongoDB setup for AI Lecture Assistant

## Why you might see `ECONNREFUSED`

- **MongoDB is not running** on your machine, so the app cannot connect to `127.0.0.1:27017` or `::1:27017`.
- Using **`localhost`** can resolve to IPv6 (`::1`). If MongoDB is only listening on IPv4 (`127.0.0.1`), the connection fails. The app now uses **`127.0.0.1`** by default to avoid this.

---

## Option A: Run MongoDB locally

### Windows

1. **Install MongoDB Community** (if not installed):  
   https://www.mongodb.com/try/download/community  

2. **Start the service** (typical install):
   ```bash
   net start MongoDB
   ```
   Or run the server manually:
   ```bash
   mongod --dbpath C:\data\db
   ```
   (Create `C:\data\db` if needed.)

### macOS (Homebrew)

```bash
brew services start mongodb-community
```

Or run in the foreground:

```bash
mongod --config /opt/homebrew/etc/mongod.conf
```

### Linux (systemd)

```bash
sudo systemctl start mongod
```

---

## Option B: Use MongoDB Atlas (cloud)

1. Create a free cluster at https://www.mongodb.com/cloud/atlas  
2. Create a database user and get the connection string (e.g. `mongodb+srv://user:pass@cluster.xxxxx.mongodb.net/lecture_assistant`)  
3. In your project `.env` set:
   ```env
   MONGODB_URI=mongodb+srv://USER:PASSWORD@cluster.xxxxx.mongodb.net/lecture_assistant?retryWrites=true&w=majority
   ```
   Replace `USER`, `PASSWORD`, and the host with your values.  
4. In Atlas: **Network Access** → add your IP (or `0.0.0.0/0` for testing only).

The app supports Atlas: if `MONGODB_URI` starts with `mongodb+srv://`, it is used as-is.

---

## What the app does

- Reads **`MONGODB_URI`** from `.env` (via `dotenv`).  
- If missing, falls back to `mongodb://127.0.0.1:27017/lecture_assistant`.  
- Replaces `localhost` with `127.0.0.1` in local URIs to avoid IPv6 issues.  
- Retries the connection every 5 seconds until MongoDB is available.  
- Uses Mongoose with timeouts: `serverSelectionTimeoutMS: 5000`, `connectTimeoutMS: 10000`.

---

## Quick check

```bash
# Start MongoDB (see commands above for your OS), then:
npm start
```

You should see: `✅ MongoDB connected: mongodb://127.0.0.1:27017/lecture_assistant` (or your Atlas host).
