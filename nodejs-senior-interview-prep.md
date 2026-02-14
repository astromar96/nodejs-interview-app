# Node.js Senior Fullstack Engineer — Interview Prep

---

## Table of Contents

1. [Node.js Core Internals](#1-nodejs-core-internals)
2. [Asynchronous Patterns](#2-asynchronous-patterns)
3. [Performance & Scalability](#3-performance--scalability)
4. [API Design](#4-api-design)
5. [Database & Data Layer](#5-database--data-layer)
6. [Security](#6-security)
7. [Testing Strategies](#7-testing-strategies)
8. [Architecture & Design Patterns](#8-architecture--design-patterns)
9. [DevOps & Deployment](#9-devops--deployment)
10. [Frontend Integration (Fullstack)](#10-frontend-integration-fullstack)
11. [System Design](#11-system-design)
12. [TypeScript with Node.js](#12-typescript-with-nodejs)

---

## 1. Node.js Core Internals

### Q1: Explain the Node.js event loop in detail. What are its phases?

**Answer:**

The event loop is the mechanism that allows Node.js to perform non-blocking I/O despite JavaScript being single-threaded. It offloads operations to the OS kernel or the libuv thread pool when possible.

**Phases (in order):**

1. **Timers** — Executes callbacks scheduled by `setTimeout()` and `setInterval()`.
2. **Pending callbacks** — Executes I/O callbacks deferred to the next loop iteration (e.g., TCP errors).
3. **Idle/Prepare** — Internal use only.
4. **Poll** — Retrieves new I/O events; executes I/O-related callbacks. If the poll queue is empty, it will wait here for callbacks or check for timers.
5. **Check** — `setImmediate()` callbacks are invoked here.
6. **Close callbacks** — e.g., `socket.on('close', ...)`.

**Between each phase**, Node processes the **microtask queue** (`process.nextTick()` first, then resolved Promises).

```
   ┌───────────────────────────┐
┌─>│           timers          │
│  └─────────────┬─────────────┘
│  ┌─────────────┴─────────────┐
│  │     pending callbacks     │
│  └─────────────┬─────────────┘
│  ┌─────────────┴─────────────┐
│  │       idle, prepare       │
│  └─────────────┬─────────────┘
│  ┌─────────────┴─────────────┐
│  │           poll            │
│  └─────────────┬─────────────┘
│  ┌─────────────┴─────────────┐
│  │           check           │
│  └─────────────┬─────────────┘
│  ┌─────────────┴─────────────┐
│  │      close callbacks      │
│  └─────────────┬─────────────┘
└─────────────────────────────────┘
```

**Key insight:** `process.nextTick()` fires before any phase transition (it's a microtask), while `setImmediate()` fires in the **check** phase. In the main module, their order relative to each other is non-deterministic, but inside an I/O callback `setImmediate()` always fires before `setTimeout(fn, 0)`.

---

### Q2: What is libuv and why does Node.js need it?

**Answer:**

**libuv** is a C library that provides Node.js with:

- **The event loop** implementation
- **Asynchronous I/O** (file system, DNS, networking)
- **Thread pool** (default 4 threads, configurable via `UV_THREADPOOL_SIZE` up to 1024)
- **Cross-platform abstraction** over OS async primitives (epoll on Linux, kqueue on macOS, IOCP on Windows)

**Why it's needed:** JavaScript is single-threaded, but the OS can handle I/O concurrently. libuv bridges this gap — it delegates blocking operations (like file reads, DNS lookups, crypto) to its thread pool and uses OS-level async APIs for network I/O. When the operation completes, libuv queues the callback for the event loop to pick up.

**Thread pool operations:** `fs.*`, `dns.lookup()`, `crypto.pbkdf2()`, `zlib.*`
**Kernel-handled (no thread pool):** TCP/UDP sockets, pipes, `dns.resolve*()`

---

### Q3: What are Streams in Node.js? Explain the different types and when you'd use each.

**Answer:**

Streams are abstractions for working with data in chunks rather than loading everything into memory at once. They implement the `EventEmitter` interface.

**Four types:**

| Type | Description | Example |
|------|-------------|---------|
| **Readable** | Source of data | `fs.createReadStream()`, `http.IncomingMessage` |
| **Writable** | Destination for data | `fs.createWriteStream()`, `http.ServerResponse` |
| **Duplex** | Both readable and writable | `net.Socket`, `TCP socket` |
| **Transform** | Duplex that modifies data in transit | `zlib.createGzip()`, `crypto.createCipher()` |

**Key concepts:**

- **Backpressure:** When the writable stream can't consume data as fast as the readable produces it, `.pipe()` automatically handles pausing/resuming.
- **Object mode:** Streams can work with any JS value, not just strings/Buffers.
- **Highwater mark:** Buffer threshold (default 16KB for bytes, 16 objects for object mode).

```js
// Efficient file copy using streams with backpressure
const { pipeline } = require('stream/promises');
const fs = require('fs');
const zlib = require('zlib');

await pipeline(
  fs.createReadStream('input.log'),
  zlib.createGzip(),
  fs.createWriteStream('input.log.gz')
);
// pipeline automatically handles errors and cleanup
```

**Senior-level insight:** Always prefer `stream.pipeline()` over `.pipe()` because `.pipe()` does not forward errors or clean up streams on failure.

---

### Q4: Explain the difference between `process.nextTick()`, `setImmediate()`, and `queueMicrotask()`.

**Answer:**

| Method | Queue | When it fires |
|--------|-------|---------------|
| `process.nextTick()` | nextTick queue (Node-specific) | **Before** any other microtask, between every event loop phase |
| `queueMicrotask()` | Microtask queue (standard) | After nextTick queue, before next event loop phase |
| `setImmediate()` | Check phase (macrotask) | In the **check** phase of the event loop |

**Priority order:** `process.nextTick()` > `queueMicrotask()` (Promises) > `setImmediate()`

```js
setImmediate(() => console.log('1 - setImmediate'));
process.nextTick(() => console.log('2 - nextTick'));
queueMicrotask(() => console.log('3 - queueMicrotask'));
Promise.resolve().then(() => console.log('4 - Promise'));

// Output:
// 2 - nextTick
// 3 - queueMicrotask
// 4 - Promise
// 1 - setImmediate
```

**Warning:** Recursive `process.nextTick()` calls can starve the event loop because they always run before returning to the loop. Prefer `setImmediate()` for recursive deferral.

---

### Q5: What is the V8 engine's garbage collection strategy and how does it impact Node.js?

**Answer:**

V8 uses a **generational garbage collector** with two main areas:

- **Young generation (Scavenger):** Small, frequently collected. Objects start here. Uses a **semi-space** algorithm — copies live objects between two halves. Very fast (1-2ms).
- **Old generation (Mark-Sweep-Compact):** Objects that survive two scavenge cycles get promoted here. Uses **mark-and-sweep** with optional compaction. Slower (can cause pauses of 50-100ms+).

**Impact on Node.js:**
- **GC pauses** can cause latency spikes in HTTP servers.
- Default heap limit: ~1.5GB (64-bit). Increase with `--max-old-space-size=4096`.
- Monitor with `--trace-gc` or `process.memoryUsage()`.

**Common memory leaks in Node.js:**
1. Global variables / accidental closures retaining references
2. Unremoved event listeners (`emitter.on()` without cleanup)
3. Unclosed streams or database connections
4. Caching without eviction (unbounded Maps/Objects)

```js
// Detect leak pattern
setInterval(() => {
  const { heapUsed, heapTotal } = process.memoryUsage();
  console.log(`Heap: ${(heapUsed / 1024 / 1024).toFixed(1)}MB / ${(heapTotal / 1024 / 1024).toFixed(1)}MB`);
}, 5000);
```

---

## 2. Asynchronous Patterns

### Q1: What are the differences between callbacks, Promises, and async/await? When would you use each?

**Answer:**

| Pattern | Error Handling | Composability | Readability |
|---------|---------------|---------------|-------------|
| **Callbacks** | Error-first (`(err, result)`) | Callback hell, hard to compose | Poor for complex flows |
| **Promises** | `.catch()`, `.finally()` | `.then()` chaining, `Promise.all()` | Good |
| **async/await** | `try/catch` | Sequential + `Promise.all()` | Excellent, looks synchronous |

**When to use what:**
- **Callbacks:** Legacy APIs, simple event handlers, performance-critical hot paths (marginal overhead savings).
- **Promises:** When you need to compose async operations, return values from library functions.
- **async/await:** Default choice. Use everywhere unless you have a specific reason not to.

```js
// Concurrent execution with async/await (NOT sequential)
const [users, posts, comments] = await Promise.all([
  fetchUsers(),
  fetchPosts(),
  fetchComments()
]);

// Sequential when results depend on each other
const user = await fetchUser(id);
const posts = await fetchPostsByUser(user.id);
```

---

### Q2: Explain error handling best practices in async Node.js code. What happens with unhandled rejections?

**Answer:**

**Best practices:**

```js
// 1. Always handle promise rejections
async function riskyOperation() {
  try {
    const result = await someAsyncCall();
    return result;
  } catch (err) {
    // Log, transform, or rethrow — don't swallow
    logger.error('Operation failed', { error: err.message, stack: err.stack });
    throw new AppError('OPERATION_FAILED', err); // wrap with context
  }
}

// 2. Use error-handling middleware (Express)
app.use((err, req, res, next) => {
  const status = err.statusCode || 500;
  res.status(status).json({
    error: err.isOperational ? err.message : 'Internal server error'
  });
});

// 3. Distinguish operational vs programmer errors
class AppError extends Error {
  constructor(message, statusCode, isOperational = true) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = isOperational;
  }
}
```

**Unhandled rejections (Node.js 15+):** By default, the process **crashes** on unhandled rejection (like an uncaught exception). In earlier versions, it only emitted a warning.

```js
// Global safety nets (log + graceful shutdown, don't silently continue)
process.on('unhandledRejection', (reason, promise) => {
  logger.fatal('Unhandled Rejection', { reason });
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  logger.fatal('Uncaught Exception', { error: err });
  process.exit(1);
});
```

**Senior-level insight:** Never use these handlers to "recover" — the process may be in an inconsistent state. Use them to log and perform a graceful shutdown (close server, flush logs, release resources).

---

### Q3: How would you limit concurrency when processing a large array of async tasks?

**Answer:**

```js
// Approach 1: Manual concurrency limiter
async function asyncPool(limit, items, fn) {
  const results = [];
  const executing = new Set();

  for (const [index, item] of items.entries()) {
    const promise = fn(item, index).then(result => {
      executing.delete(promise);
      return result;
    });
    results.push(promise);
    executing.add(promise);

    if (executing.size >= limit) {
      await Promise.race(executing);
    }
  }

  return Promise.all(results);
}

// Usage: process 100 URLs, max 5 at a time
const results = await asyncPool(5, urls, async (url) => {
  const res = await fetch(url);
  return res.json();
});

// Approach 2: Using p-limit (popular library)
import pLimit from 'p-limit';
const limit = pLimit(5);
const results = await Promise.all(
  urls.map(url => limit(() => fetch(url)))
);
```

**Why this matters:** Without concurrency control, `Promise.all(urls.map(fetch))` fires all requests simultaneously — overloading the target server, exhausting file descriptors, or causing OOM with large datasets.

---

### Q4: What are AbortController and AbortSignal? How do you use them in Node.js?

**Answer:**

`AbortController` provides a standardized way to **cancel async operations** (fetch requests, timers, streams, DB queries).

```js
const controller = new AbortController();
const { signal } = controller;

// Cancel after 5 seconds
setTimeout(() => controller.abort(), 5000);

try {
  // Fetch with cancellation
  const res = await fetch('https://api.example.com/data', { signal });
  const data = await res.json();
} catch (err) {
  if (err.name === 'AbortError') {
    console.log('Request was cancelled');
  } else {
    throw err;
  }
}

// Works with Node.js built-in APIs too
const { readFile } = require('fs/promises');
await readFile('/large/file.txt', { signal });

// EventEmitter with abort
const { once } = require('events');
await once(emitter, 'data', { signal });

// setTimeout with abort
const { setTimeout: sleep } = require('timers/promises');
await sleep(10000, undefined, { signal });
```

**Senior-level insight:** Use `AbortSignal.timeout(ms)` (Node 18+) as a shorthand for timeout-based cancellation:
```js
await fetch(url, { signal: AbortSignal.timeout(5000) });
```

---

## 3. Performance & Scalability

### Q1: How do you identify and fix memory leaks in a Node.js application?

**Answer:**

**Detection:**

1. **Monitor process memory over time:**
   ```js
   setInterval(() => console.log(process.memoryUsage()), 10000);
   ```
   A continuously growing `heapUsed` indicates a leak.

2. **Heap snapshots:**
   ```bash
   node --inspect app.js
   # Open Chrome DevTools → Memory → Take Heap Snapshot
   # Compare snapshots taken at different times
   ```

3. **`--inspect` + `--expose-gc`:**
   ```js
   global.gc(); // Force GC
   // If heapUsed still grows after forced GC → real leak
   ```

**Common leak patterns and fixes:**

```js
// LEAK: Unbounded cache
const cache = {};
function getData(key) {
  if (!cache[key]) cache[key] = fetchFromDB(key); // never evicts!
  return cache[key];
}

// FIX: Use LRU cache with max size
const { LRUCache } = require('lru-cache');
const cache = new LRUCache({ max: 500, ttl: 1000 * 60 * 5 });

// LEAK: Event listener accumulation
function handleRequest(req, res) {
  db.on('error', handleError); // adds a new listener every request!
}

// FIX: Use .once() or clean up listeners
function handleRequest(req, res) {
  db.once('error', handleError);
  // OR
  const handler = (err) => { /* ... */ };
  db.on('error', handler);
  res.on('finish', () => db.removeListener('error', handler));
}

// LEAK: Closures retaining large objects
function processData() {
  const hugeData = loadGigabyteFile();
  return function summarize() {
    return hugeData.length; // closure keeps hugeData alive forever
  };
}

// FIX: Extract what you need, release the reference
function processData() {
  const hugeData = loadGigabyteFile();
  const length = hugeData.length;
  return () => length;
}
```

---

### Q2: Explain the Cluster module vs Worker Threads. When would you use each?

**Answer:**

| Feature | Cluster | Worker Threads |
|---------|---------|----------------|
| **Model** | Multiple processes | Multiple threads in one process |
| **Memory** | Separate (each process has its own heap) | Shared (`SharedArrayBuffer`) |
| **Communication** | IPC (serialized messages) | `MessagePort` + shared memory |
| **Use case** | Scale HTTP servers across CPU cores | CPU-intensive computation |
| **Isolation** | Full (crash doesn't affect others) | Partial (bad thread can crash process) |

```js
// Cluster — scale an HTTP server
const cluster = require('cluster');
const os = require('os');

if (cluster.isPrimary) {
  const numCPUs = os.cpus().length;
  for (let i = 0; i < numCPUs; i++) {
    cluster.fork();
  }
  cluster.on('exit', (worker) => {
    console.log(`Worker ${worker.process.pid} died, restarting...`);
    cluster.fork();
  });
} else {
  require('./server'); // Each worker runs the server
}

// Worker Threads — offload CPU work
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

if (isMainThread) {
  const worker = new Worker(__filename, { workerData: { input: largeArray } });
  worker.on('message', (result) => console.log('Result:', result));
} else {
  const result = heavyComputation(workerData.input);
  parentPort.postMessage(result);
}
```

**Senior-level insight:** In production, prefer **PM2** or **Kubernetes horizontal scaling** over manual cluster code. Use Worker Threads for CPU tasks like image processing, CSV parsing, or cryptographic operations that would block the event loop.

---

### Q3: How would you optimize a slow Node.js API endpoint?

**Answer:**

**Systematic approach (in order of impact):**

1. **Measure first:**
   ```js
   console.time('db-query');
   const data = await db.query(sql);
   console.timeEnd('db-query'); // Find the actual bottleneck
   ```

2. **Database optimization:**
   - Add indexes for query patterns
   - Use `EXPLAIN ANALYZE` on slow queries
   - Select only needed columns (`SELECT *` is wasteful)
   - Use connection pooling (avoid creating connections per request)

3. **Caching:**
   ```js
   // In-memory for hot data
   const cache = new LRUCache({ max: 1000, ttl: 60_000 });

   // Redis for shared cache across instances
   const cached = await redis.get(cacheKey);
   if (cached) return JSON.parse(cached);
   const data = await db.query(sql);
   await redis.setex(cacheKey, 300, JSON.stringify(data));
   ```

4. **Pagination:** Never return unbounded result sets.

5. **Compression:** Use `compression` middleware for responses > 1KB.

6. **Avoid blocking the event loop:**
   ```js
   // BAD: synchronous JSON parse of large payload
   const data = JSON.parse(hugeString);

   // BETTER: use streaming JSON parser
   const { parser } = require('stream-json');
   ```

7. **HTTP optimizations:** `Connection: keep-alive`, HTTP/2, ETag caching headers.

8. **Profile with clinic.js:**
   ```bash
   npx clinic doctor -- node app.js
   npx clinic flame -- node app.js  # flamegraph for CPU bottlenecks
   npx clinic bubbleprof -- node app.js  # async flow analysis
   ```

---

### Q4: What is the event loop lag and how do you monitor it?

**Answer:**

Event loop lag is the delay between when a timer is scheduled and when it actually fires. High lag means the event loop is blocked by synchronous code or overwhelmed.

```js
// Simple lag measurement
function measureLag() {
  const start = process.hrtime.bigint();
  setImmediate(() => {
    const lag = Number(process.hrtime.bigint() - start) / 1e6; // ms
    console.log(`Event loop lag: ${lag.toFixed(2)}ms`);
  });
}
setInterval(measureLag, 1000);

// Using monitorEventLoopDelay (Node.js 11+)
const { monitorEventLoopDelay } = require('perf_hooks');
const histogram = monitorEventLoopDelay({ resolution: 20 });
histogram.enable();

setInterval(() => {
  console.log({
    min: histogram.min / 1e6,
    max: histogram.max / 1e6,
    mean: histogram.mean / 1e6,
    p99: histogram.percentile(99) / 1e6
  });
  histogram.reset();
}, 5000);
```

**Healthy target:** p99 < 50ms. If > 100ms, investigate CPU-bound code or synchronous operations.

---

## 4. API Design

### Q1: How would you design a RESTful API? What makes an API "senior-level"?

**Answer:**

**Core principles:**

```
GET    /api/v1/users          → List users (with pagination)
GET    /api/v1/users/:id      → Get single user
POST   /api/v1/users          → Create user
PUT    /api/v1/users/:id      → Full update
PATCH  /api/v1/users/:id      → Partial update
DELETE /api/v1/users/:id      → Delete user
```

**Senior-level considerations:**

1. **Consistent error format:**
   ```json
   {
     "error": {
       "code": "VALIDATION_ERROR",
       "message": "Email is required",
       "details": [{ "field": "email", "constraint": "required" }]
     }
   }
   ```

2. **Pagination:**
   ```
   GET /api/v1/users?page=2&limit=20
   Response headers: X-Total-Count, Link (RFC 5988)
   ```
   Prefer cursor-based pagination for large datasets:
   ```
   GET /api/v1/users?cursor=eyJpZCI6MTAwfQ&limit=20
   ```

3. **Versioning:** URL-based (`/v1/`) is simplest; header-based (`Accept: application/vnd.api.v1+json`) is more RESTful.

4. **Rate limiting headers:**
   ```
   X-RateLimit-Limit: 100
   X-RateLimit-Remaining: 95
   X-RateLimit-Reset: 1672531200
   ```

5. **HATEOAS (links for discoverability):**
   ```json
   {
     "id": 1,
     "name": "John",
     "_links": {
       "self": "/api/v1/users/1",
       "posts": "/api/v1/users/1/posts"
     }
   }
   ```

6. **Idempotency:** `PUT` and `DELETE` must be idempotent. For `POST`, support idempotency keys:
   ```
   POST /api/v1/payments
   Idempotency-Key: unique-request-id-123
   ```

---

### Q2: Compare REST vs GraphQL vs gRPC. When would you choose each?

**Answer:**

| Aspect | REST | GraphQL | gRPC |
|--------|------|---------|------|
| **Protocol** | HTTP/1.1+ | HTTP (typically POST) | HTTP/2 |
| **Data format** | JSON | JSON | Protocol Buffers (binary) |
| **Schema** | OpenAPI (optional) | SDL (mandatory) | .proto files (mandatory) |
| **Over/under-fetching** | Common problem | Solved (client picks fields) | Solved (defined messages) |
| **Caching** | Built-in (HTTP cache) | Complex (needs custom) | Not built-in |
| **Real-time** | Polling / WebSockets | Subscriptions | Bidirectional streaming |
| **Best for** | Public APIs, CRUD | Complex UIs, mobile | Microservices, low-latency |

**Decision guide:**
- **REST:** Public APIs, simple CRUD, when HTTP caching matters, team is familiar.
- **GraphQL:** Multiple consumers with different data needs (mobile vs web), deeply nested data, rapid frontend iteration.
- **gRPC:** Internal microservice communication, high throughput, strong typing, streaming.

---

### Q3: How do you implement authentication and authorization in a Node.js API?

**Answer:**

```js
// JWT-based authentication
const jwt = require('jsonwebtoken');

// Login — issue tokens
app.post('/auth/login', async (req, res) => {
  const user = await verifyCredentials(req.body.email, req.body.password);
  const accessToken = jwt.sign(
    { sub: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );
  const refreshToken = jwt.sign(
    { sub: user.id },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: '7d' }
  );
  // Store refresh token in DB (to allow revocation)
  await storeRefreshToken(user.id, refreshToken);
  res.json({ accessToken, refreshToken });
});

// Auth middleware
function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Missing token' });

  try {
    req.user = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// Authorization middleware (RBAC)
function authorize(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
}

// Usage
app.delete('/api/users/:id', authenticate, authorize('admin'), deleteUser);
```

**Senior-level considerations:**
- **Short-lived access tokens** (15m) + **long-lived refresh tokens** (7d) stored in DB
- **Token rotation:** Issue a new refresh token on each refresh, invalidate the old one
- **Refresh token reuse detection:** If a revoked refresh token is used, invalidate ALL tokens for that user (indicates theft)
- Store refresh tokens hashed, never in plain text
- Use **httpOnly, secure, sameSite** cookies for web apps (not localStorage)

---

## 5. Database & Data Layer

### Q1: How do you handle database connection pooling in Node.js?

**Answer:**

```js
// PostgreSQL with pg (native pool)
const { Pool } = require('pg');
const pool = new Pool({
  host: process.env.DB_HOST,
  port: 5432,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  max: 20,                  // max connections in pool
  idleTimeoutMillis: 30000, // close idle connections after 30s
  connectionTimeoutMillis: 5000, // fail if can't connect in 5s
});

// Usage — pool manages checkout/checkin automatically
const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);

// IMPORTANT: For transactions, checkout a single client
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query('UPDATE accounts SET balance = balance - $1 WHERE id = $2', [amount, fromId]);
  await client.query('UPDATE accounts SET balance = balance + $1 WHERE id = $2', [amount, toId]);
  await client.query('COMMIT');
} catch (err) {
  await client.query('ROLLBACK');
  throw err;
} finally {
  client.release(); // ALWAYS release back to pool
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  await pool.end(); // wait for active queries to finish
  process.exit(0);
});
```

**Pool sizing rule of thumb:** `connections = (core_count * 2) + effective_spindle_count`. For most Node.js apps, 10-20 connections per process is optimal. More connections ≠ more throughput — context switching overhead increases.

---

### Q2: SQL vs NoSQL — how do you decide?

**Answer:**

| Factor | SQL (PostgreSQL, MySQL) | NoSQL (MongoDB, DynamoDB) |
|--------|------------------------|--------------------------|
| **Data model** | Structured, relational | Flexible, document/key-value |
| **Schema** | Strict, enforced | Schema-less or schema-on-read |
| **Transactions** | Full ACID | Limited (document-level in MongoDB) |
| **Joins** | Native, efficient | Manual (application-level) |
| **Scaling** | Vertical (read replicas for reads) | Horizontal (sharding built-in) |
| **Query flexibility** | Ad-hoc queries (SQL) | Limited query patterns |
| **Best for** | Complex relationships, financial data, reporting | High write throughput, flexible schemas, caching |

**Choose SQL when:**
- Data has clear relationships (users → orders → items)
- You need transactions across multiple entities
- You need complex queries and aggregations
- Data integrity is critical (financial, healthcare)

**Choose NoSQL when:**
- Schema evolves rapidly (early-stage product)
- Data is naturally document-shaped (CMS, catalogs)
- You need horizontal scaling for massive write throughput
- Access patterns are simple and well-known

**Senior insight:** PostgreSQL with JSONB columns often gives you the best of both worlds — relational structure with flexible document storage where needed.

---

### Q3: How do you handle database migrations in a production Node.js application?

**Answer:**

```bash
# Using Knex.js migrations
npx knex migrate:make create_users_table

# Using Prisma
npx prisma migrate dev --name create_users
npx prisma migrate deploy  # production
```

```js
// Knex migration example
exports.up = function(knex) {
  return knex.schema.createTable('users', (table) => {
    table.increments('id').primary();
    table.string('email').notNullable().unique();
    table.string('password_hash').notNullable();
    table.enum('role', ['user', 'admin']).defaultTo('user');
    table.timestamps(true, true); // created_at, updated_at
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('users');
};
```

**Production best practices:**
1. **Never run migrations automatically** on app startup — run them as a separate step in CI/CD
2. **Make migrations backwards-compatible** (zero-downtime deployments):
   - Adding a column → safe
   - Removing a column → deploy code that stops using it first, then remove
   - Renaming a column → add new column, backfill, deploy code for new column, drop old
3. **Always test down migrations** (rollback)
4. **Lock migrations** — prevent multiple instances from running migrations simultaneously
5. **Version control** all migration files

---

### Q4: Explain N+1 query problem and how to solve it.

**Answer:**

```js
// N+1 PROBLEM: 1 query for posts + N queries for each post's author
const posts = await db.query('SELECT * FROM posts LIMIT 20');  // 1 query
for (const post of posts) {
  post.author = await db.query('SELECT * FROM users WHERE id = $1', [post.author_id]); // 20 queries!
}
// Total: 21 queries

// FIX 1: JOIN
const posts = await db.query(`
  SELECT p.*, u.name as author_name, u.email as author_email
  FROM posts p
  JOIN users u ON p.author_id = u.id
  LIMIT 20
`); // 1 query

// FIX 2: Batch loading (DataLoader pattern — especially useful in GraphQL)
const DataLoader = require('dataloader');
const userLoader = new DataLoader(async (userIds) => {
  const users = await db.query('SELECT * FROM users WHERE id = ANY($1)', [userIds]);
  const userMap = new Map(users.map(u => [u.id, u]));
  return userIds.map(id => userMap.get(id)); // maintain order
});

// Now multiple resolvers calling userLoader.load(id) get batched automatically
const posts = await db.query('SELECT * FROM posts LIMIT 20');
const authors = await Promise.all(posts.map(p => userLoader.load(p.author_id)));
// Total: 2 queries (posts + batched users)
```

---

## 6. Security

### Q1: What are the most critical security concerns for a Node.js application and how do you mitigate them?

**Answer:**

**1. Injection Attacks (SQL, NoSQL, Command):**
```js
// BAD
db.query(`SELECT * FROM users WHERE email = '${req.body.email}'`);

// GOOD — parameterized queries
db.query('SELECT * FROM users WHERE email = $1', [req.body.email]);
```

**2. XSS (Cross-Site Scripting):**
```js
// Set security headers
const helmet = require('helmet');
app.use(helmet()); // Sets CSP, X-XSS-Protection, X-Frame-Options, etc.

// Sanitize user input before rendering
const sanitizeHtml = require('sanitize-html');
const clean = sanitizeHtml(userInput);
```

**3. CSRF (Cross-Site Request Forgery):**
```js
const csrf = require('csurf');
app.use(csrf({ cookie: true }));
// For SPAs: use SameSite cookies + custom header check
```

**4. Rate Limiting:**
```js
const rateLimit = require('express-rate-limit');
app.use('/api/', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
}));

// Stricter for auth endpoints
app.use('/auth/', rateLimit({ windowMs: 15 * 60 * 1000, max: 5 }));
```

**5. Dependency vulnerabilities:**
```bash
npm audit
npx snyk test
```

**6. Secrets management:**
- Never commit secrets to git
- Use environment variables or a secrets manager (AWS Secrets Manager, Vault)
- Use `.env` files locally with `dotenv`, but **never in production**

**7. Input validation:**
```js
const Joi = require('joi');
const schema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().min(8).max(128).required(),
  age: Joi.number().integer().min(13).max(150)
});
const { error, value } = schema.validate(req.body);
```

---

### Q2: How would you implement rate limiting at scale?

**Answer:**

```js
// 1. Token Bucket with Redis (distributed rate limiting)
const Redis = require('ioredis');
const redis = new Redis();

async function rateLimiter(key, limit, windowSec) {
  const current = await redis.incr(key);
  if (current === 1) {
    await redis.expire(key, windowSec);
  }
  if (current > limit) {
    const ttl = await redis.ttl(key);
    return { allowed: false, retryAfter: ttl };
  }
  return { allowed: true, remaining: limit - current };
}

// Middleware
app.use(async (req, res, next) => {
  const key = `rate:${req.ip}`;
  const result = await rateLimiter(key, 100, 900); // 100 req per 15 min
  res.set('X-RateLimit-Limit', 100);
  res.set('X-RateLimit-Remaining', result.remaining ?? 0);

  if (!result.allowed) {
    res.set('Retry-After', result.retryAfter);
    return res.status(429).json({ error: 'Too many requests' });
  }
  next();
});

// 2. Sliding Window (more accurate)
async function slidingWindowRateLimit(key, limit, windowMs) {
  const now = Date.now();
  const windowStart = now - windowMs;

  await redis.multi()
    .zremrangebyscore(key, 0, windowStart) // remove old entries
    .zadd(key, now, `${now}-${Math.random()}`) // add current
    .zcard(key) // count entries in window
    .expire(key, Math.ceil(windowMs / 1000))
    .exec();

  const count = await redis.zcard(key);
  return count <= limit;
}
```

**Layers of rate limiting:**
1. **Reverse proxy (Nginx/Cloudflare):** First line of defense for DDoS
2. **API Gateway:** Per-API-key limits
3. **Application level:** Per-user, per-endpoint limits
4. **Database level:** Connection pool limits

---

## 7. Testing Strategies

### Q1: How would you structure a comprehensive test suite for a Node.js API?

**Answer:**

**Testing pyramid:**
```
        /  E2E  \          ~5%   (Playwright, Supertest against real DB)
       / Integ.  \        ~25%   (API tests, DB integration)
      /   Unit    \       ~70%   (Pure logic, isolated functions)
```

```js
// Unit test — pure logic, no I/O
// __tests__/utils/pricing.test.js
describe('calculateDiscount', () => {
  it('applies 10% discount for orders over $100', () => {
    expect(calculateDiscount(150)).toBe(135);
  });

  it('returns original price for orders under $100', () => {
    expect(calculateDiscount(50)).toBe(50);
  });

  it('throws for negative amounts', () => {
    expect(() => calculateDiscount(-10)).toThrow('Amount must be positive');
  });
});

// Integration test — real database, real HTTP
// __tests__/api/users.integration.test.js
describe('POST /api/users', () => {
  beforeEach(async () => {
    await db.migrate.latest();
    await db.seed.run();
  });

  afterEach(async () => {
    await db('users').truncate();
  });

  it('creates a user and returns 201', async () => {
    const res = await request(app)
      .post('/api/users')
      .send({ email: 'test@example.com', password: 'securePass123' })
      .expect(201);

    expect(res.body).toMatchObject({ email: 'test@example.com' });
    expect(res.body).not.toHaveProperty('password');

    // Verify in database
    const user = await db('users').where({ email: 'test@example.com' }).first();
    expect(user).toBeDefined();
  });

  it('returns 409 for duplicate email', async () => {
    await request(app).post('/api/users').send({ email: 'existing@test.com', password: 'pass123' });
    await request(app)
      .post('/api/users')
      .send({ email: 'existing@test.com', password: 'pass456' })
      .expect(409);
  });
});
```

---

### Q2: How do you mock external dependencies in tests?

**Answer:**

```js
// 1. Jest manual mocks
jest.mock('../services/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue({ messageId: 'mock-123' })
}));

// 2. Dependency injection (preferred — testable by design)
class UserService {
  constructor(db, emailService) { // inject dependencies
    this.db = db;
    this.emailService = emailService;
  }

  async createUser(data) {
    const user = await this.db.insert('users', data);
    await this.emailService.sendWelcome(user.email);
    return user;
  }
}

// In test:
const mockDb = { insert: jest.fn().mockResolvedValue({ id: 1, email: 'test@test.com' }) };
const mockEmail = { sendWelcome: jest.fn().mockResolvedValue(true) };
const service = new UserService(mockDb, mockEmail);

// 3. HTTP mocking with nock (for external APIs)
const nock = require('nock');

nock('https://api.stripe.com')
  .post('/v1/charges')
  .reply(200, { id: 'ch_123', status: 'succeeded' });

// 4. MSW (Mock Service Worker) for more realistic mocking
const { setupServer } = require('msw/node');
const { http, HttpResponse } = require('msw');

const server = setupServer(
  http.get('https://api.github.com/users/:username', ({ params }) => {
    return HttpResponse.json({ login: params.username, id: 1 });
  })
);

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
```

**Senior-level insight:** Prefer **dependency injection** over monkey-patching/mocking. It makes code testable without relying on test framework magic, and it works with any test runner.

---

### Q3: What is your approach to testing error scenarios and edge cases?

**Answer:**

```js
describe('Payment processing', () => {
  // Happy path
  it('processes valid payment successfully', async () => { /* ... */ });

  // Error scenarios
  it('returns 400 for invalid card number', async () => {
    const res = await request(app)
      .post('/api/payments')
      .send({ cardNumber: 'invalid', amount: 100 })
      .expect(400);
    expect(res.body.error.code).toBe('INVALID_CARD');
  });

  it('returns 402 for insufficient funds', async () => {
    nock('https://api.stripe.com')
      .post('/v1/charges')
      .reply(402, { error: { code: 'insufficient_funds' } });

    const res = await request(app)
      .post('/api/payments')
      .send({ cardNumber: '4242...', amount: 999999 })
      .expect(402);
  });

  it('retries on network timeout and succeeds', async () => {
    let attempts = 0;
    nock('https://api.stripe.com')
      .post('/v1/charges')
      .times(2)
      .replyWithError('ETIMEDOUT')
      .post('/v1/charges')
      .reply(200, { id: 'ch_123' });

    const result = await paymentService.charge(100);
    expect(result.id).toBe('ch_123');
  });

  // Edge cases
  it('handles zero amount', async () => { /* ... */ });
  it('handles maximum amount boundary', async () => { /* ... */ });
  it('handles concurrent duplicate requests (idempotency)', async () => { /* ... */ });
  it('handles database connection failure gracefully', async () => { /* ... */ });
  it('handles malformed JSON body', async () => {
    await request(app)
      .post('/api/payments')
      .set('Content-Type', 'application/json')
      .send('not json')
      .expect(400);
  });
});
```

---

## 8. Architecture & Design Patterns

### Q1: Monolith vs Microservices — how do you decide?

**Answer:**

**Start with a monolith.** Microservices are an optimization, not a starting architecture.

| Factor | Monolith | Microservices |
|--------|----------|---------------|
| **Complexity** | Low (one repo, one deploy) | High (distributed systems) |
| **Team size** | < 10 engineers | Multiple autonomous teams |
| **Deploy speed** | Full deploy every time | Independent service deploys |
| **Data consistency** | Transactions are easy | Eventual consistency, sagas |
| **Debugging** | Stack traces, simple | Distributed tracing (Jaeger) |
| **Latency** | Function calls | Network calls (10-100x slower) |

**When to move to microservices:**
1. Different parts need to scale independently
2. Multiple teams step on each other's toes
3. Different services need different tech stacks
4. Deployment of one area shouldn't risk another
5. A clear bounded context emerges

**Modular monolith** — the pragmatic middle ground:
```
src/
  modules/
    users/
      routes.js
      service.js
      repository.js
      model.js
    orders/
      routes.js
      service.js
      repository.js
      model.js
    payments/
      ...
  shared/
    middleware/
    utils/
```
Each module has clear boundaries and communicates through defined interfaces. When a module needs to become a service, the refactor is straightforward.

---

### Q2: Explain the Repository and Service Layer patterns.

**Answer:**

```js
// Repository — data access abstraction (handles DB specifics)
class UserRepository {
  constructor(db) {
    this.db = db;
  }

  async findById(id) {
    return this.db('users').where({ id }).first();
  }

  async findByEmail(email) {
    return this.db('users').where({ email }).first();
  }

  async create(data) {
    const [user] = await this.db('users').insert(data).returning('*');
    return user;
  }

  async update(id, data) {
    const [user] = await this.db('users').where({ id }).update(data).returning('*');
    return user;
  }
}

// Service — business logic (orchestrates repositories, enforces rules)
class UserService {
  constructor(userRepo, emailService, eventBus) {
    this.userRepo = userRepo;
    this.emailService = emailService;
    this.eventBus = eventBus;
  }

  async register(data) {
    const existing = await this.userRepo.findByEmail(data.email);
    if (existing) throw new ConflictError('Email already registered');

    const hashedPassword = await bcrypt.hash(data.password, 12);
    const user = await this.userRepo.create({
      ...data,
      password: hashedPassword
    });

    await this.emailService.sendWelcome(user.email);
    this.eventBus.emit('user.registered', { userId: user.id });

    return { id: user.id, email: user.email, name: user.name };
  }
}

// Controller/Route — thin, handles HTTP concerns only
router.post('/users', async (req, res, next) => {
  try {
    const user = await userService.register(req.body);
    res.status(201).json(user);
  } catch (err) {
    next(err);
  }
});
```

**Why this pattern:**
- **Testable:** Mock the repository to test service logic without a database
- **Swappable:** Change from PostgreSQL to MongoDB by replacing the repository
- **Clean separation:** HTTP handling, business rules, and data access don't leak into each other

---

### Q3: What is event-driven architecture and how would you implement it in Node.js?

**Answer:**

```js
// 1. In-process events (EventEmitter)
const EventEmitter = require('events');
const eventBus = new EventEmitter();

// Register handlers
eventBus.on('order.placed', async (order) => {
  await inventoryService.reserve(order.items);
});
eventBus.on('order.placed', async (order) => {
  await emailService.sendConfirmation(order.customerEmail);
});
eventBus.on('order.placed', async (order) => {
  await analyticsService.track('purchase', order);
});

// Emit event
class OrderService {
  async placeOrder(data) {
    const order = await this.orderRepo.create(data);
    eventBus.emit('order.placed', order); // fire and forget
    return order;
  }
}

// 2. Distributed events with message queue (RabbitMQ / Redis Streams / Kafka)
const amqp = require('amqplib');

// Publisher
async function publishEvent(exchange, routingKey, data) {
  const channel = await connection.createChannel();
  await channel.assertExchange(exchange, 'topic', { durable: true });
  channel.publish(exchange, routingKey, Buffer.from(JSON.stringify(data)), {
    persistent: true,
    messageId: uuid(),
    timestamp: Date.now()
  });
}

// Consumer
async function consumeEvents(exchange, queue, routingKey, handler) {
  const channel = await connection.createChannel();
  await channel.assertExchange(exchange, 'topic', { durable: true });
  await channel.assertQueue(queue, { durable: true });
  await channel.bindQueue(queue, exchange, routingKey);
  await channel.prefetch(10); // process 10 at a time

  channel.consume(queue, async (msg) => {
    try {
      const data = JSON.parse(msg.content.toString());
      await handler(data);
      channel.ack(msg);
    } catch (err) {
      channel.nack(msg, false, false); // dead-letter queue
    }
  });
}

// Usage
await consumeEvents('orders', 'email-notifications', 'order.*', async (order) => {
  await emailService.sendConfirmation(order.customerEmail);
});
```

**Benefits:** Loose coupling, independent scaling, resilience (if email service is down, messages queue up). **Tradeoffs:** Eventual consistency, harder to debug, message ordering challenges.

---

## 9. DevOps & Deployment

### Q1: How do you containerize a Node.js application with Docker?

**Answer:**

```dockerfile
# Multi-stage build for minimal production image
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production && npm cache clean --force
COPY . .
RUN npm run build  # if using TypeScript

FROM node:20-alpine
# Security: run as non-root user
RUN addgroup -g 1001 appgroup && adduser -u 1001 -G appgroup -s /bin/sh -D appuser

WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./

USER appuser
EXPOSE 3000

# Use dumb-init to handle signals properly
RUN apk add --no-cache dumb-init
ENTRYPOINT ["dumb-init", "--"]

HEALTHCHECK --interval=30s --timeout=3s \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1

CMD ["node", "dist/server.js"]
```

**.dockerignore:**
```
node_modules
.git
.env
npm-debug.log
Dockerfile
docker-compose.yml
.github
coverage
__tests__
```

**Key practices:**
- **Multi-stage builds:** Reduce image size (dev deps not in final image)
- **Non-root user:** Security best practice
- **dumb-init:** Proper signal forwarding (SIGTERM for graceful shutdown)
- **HEALTHCHECK:** Container orchestrator can restart unhealthy containers
- **`npm ci`** over `npm install`: Deterministic installs from lockfile
- **Alpine base:** ~50MB vs ~350MB for full Debian image

---

### Q2: How do you implement graceful shutdown in Node.js?

**Answer:**

```js
const server = app.listen(3000);
let isShuttingDown = false;

async function gracefulShutdown(signal) {
  console.log(`Received ${signal}. Starting graceful shutdown...`);
  isShuttingDown = true;

  // 1. Stop accepting new connections
  server.close(async () => {
    console.log('HTTP server closed');

    // 2. Close database connections
    await db.destroy();
    console.log('Database connections closed');

    // 3. Close Redis connections
    await redis.quit();
    console.log('Redis connections closed');

    // 4. Close message queue connections
    await rabbitConnection.close();
    console.log('Message queue closed');

    // 5. Flush logs
    await logger.flush();

    console.log('Graceful shutdown complete');
    process.exit(0);
  });

  // 4. Force kill if shutdown takes too long
  setTimeout(() => {
    console.error('Forced shutdown after timeout');
    process.exit(1);
  }, 30000); // 30 second timeout
}

// Health check endpoint
app.get('/health', (req, res) => {
  if (isShuttingDown) {
    return res.status(503).json({ status: 'shutting_down' });
  }
  res.json({ status: 'ok' });
});

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
```

**Why this matters in production:**
- Load balancers need time to stop routing traffic
- In-flight requests should complete rather than getting killed
- Database transactions should commit or rollback cleanly
- Kubernetes sends SIGTERM and waits (default 30s) before SIGKILL

---

### Q3: What logging and monitoring practices do you follow?

**Answer:**

```js
// Structured logging with pino (fastest Node.js logger)
const pino = require('pino');
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  formatters: {
    level: (label) => ({ level: label }), // 'info' not 30
  },
  redact: ['req.headers.authorization', 'body.password'], // PII protection
});

// Request logging middleware
const pinoHttp = require('pino-http');
app.use(pinoHttp({ logger }));

// Contextual logging
app.use((req, res, next) => {
  req.log = logger.child({
    requestId: req.headers['x-request-id'] || uuid(),
    userId: req.user?.id
  });
  next();
});

// Usage in services
class OrderService {
  async placeOrder(data, log) {
    log.info({ orderId: data.id }, 'Processing order');
    // ...
    log.info({ orderId: data.id, total: order.total }, 'Order placed successfully');
  }
}
```

**Monitoring checklist:**
- **Metrics (Prometheus + Grafana):** Request rate, error rate, latency (p50/p95/p99), event loop lag, heap usage
- **Logs (ELK or Loki):** Structured JSON, log levels, request correlation IDs
- **Tracing (Jaeger/Zipkin):** Distributed request tracing across services
- **Alerts:** Error rate spikes, latency degradation, memory growth, pod restarts
- **Health checks:** `/health` (liveness) and `/ready` (readiness) endpoints

---

## 10. Frontend Integration (Fullstack)

### Q1: SSR vs CSR vs SSG — when do you use each?

**Answer:**

| Strategy | Rendering Location | First Paint | SEO | Dynamic Data |
|----------|-------------------|-------------|-----|--------------|
| **CSR** | Browser | Slow (JS must load) | Poor | Easy |
| **SSR** | Server (per request) | Fast | Excellent | Easy |
| **SSG** | Build time | Fastest | Excellent | Hard (rebuild needed) |
| **ISR** | Build + on-demand revalidation | Fast | Excellent | Good (stale-while-revalidate) |

**Decision guide:**
- **CSR:** Dashboards, admin panels, apps behind auth (SEO doesn't matter)
- **SSR:** E-commerce product pages, content that changes per user, social sharing (needs dynamic meta tags)
- **SSG:** Marketing pages, blogs, documentation (content changes infrequently)
- **ISR (Next.js):** E-commerce catalogs (thousands of products, can't rebuild all at once)

```js
// Next.js examples

// SSG — built at build time
export async function getStaticProps() {
  const posts = await fetchPosts();
  return { props: { posts }, revalidate: 60 }; // ISR: rebuild every 60s
}

// SSR — rendered per request
export async function getServerSideProps(context) {
  const user = await getUser(context.req.cookies.token);
  return { props: { user } };
}
```

---

### Q2: What is the BFF (Backend for Frontend) pattern?

**Answer:**

A **BFF** is a server-side component tailored to a specific frontend's needs, sitting between the frontend and backend microservices.

```
Mobile App  ──→  Mobile BFF  ──→
                                   ├──→ User Service
Web App     ──→  Web BFF     ──→  ├──→ Order Service
                                   ├──→ Payment Service
Admin Panel ──→  Admin BFF   ──→
```

**Why use it:**
- **Aggregation:** Combine multiple microservice calls into one response
- **Transformation:** Shape data specifically for each client (mobile needs less data than web)
- **Auth handling:** Manage tokens, sessions, cookies per-client type
- **Performance:** Mobile BFF can return minimal payloads; web BFF can return richer data

```js
// Web BFF — aggregates data from multiple services
app.get('/api/dashboard', authenticate, async (req, res) => {
  const [user, orders, notifications] = await Promise.all([
    userService.getProfile(req.user.id),
    orderService.getRecent(req.user.id, { limit: 10 }),
    notificationService.getUnread(req.user.id)
  ]);

  res.json({
    user: { name: user.name, avatar: user.avatar },
    recentOrders: orders.map(o => ({ id: o.id, total: o.total, status: o.status })),
    unreadNotifications: notifications.length
  });
});
```

**In Node.js:** BFFs are often implemented with Next.js API routes, Express, or Fastify. With GraphQL, a single BFF can serve multiple frontends (each queries only what it needs).

---

### Q3: How do you handle real-time features in a fullstack application?

**Answer:**

```js
// WebSocket with Socket.IO
const { Server } = require('socket.io');
const io = new Server(httpServer, {
  cors: { origin: 'https://app.example.com' }
});

// Authentication middleware
io.use(async (socket, next) => {
  const token = socket.handshake.auth.token;
  try {
    socket.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    next(new Error('Authentication failed'));
  }
});

// Rooms for targeted broadcasting
io.on('connection', (socket) => {
  // Join user-specific room
  socket.join(`user:${socket.user.id}`);

  // Join organization room
  socket.join(`org:${socket.user.orgId}`);

  socket.on('disconnect', () => {
    console.log(`User ${socket.user.id} disconnected`);
  });
});

// From your services, emit events
function onOrderStatusChange(order) {
  io.to(`user:${order.userId}`).emit('order:updated', {
    orderId: order.id,
    status: order.status
  });
}

// Scaling WebSockets across multiple instances
const { createAdapter } = require('@socket.io/redis-adapter');
const { createClient } = require('redis');
const pubClient = createClient({ url: 'redis://localhost:6379' });
const subClient = pubClient.duplicate();
await Promise.all([pubClient.connect(), subClient.connect()]);
io.adapter(createAdapter(pubClient, subClient));
```

**Alternatives to WebSockets:**
- **SSE (Server-Sent Events):** Unidirectional (server → client), simpler, works through proxies. Good for notifications, live feeds.
- **Long polling:** Fallback when WebSockets aren't available.
- **WebTransport:** Newer, built on HTTP/3, supports unreliable delivery (useful for gaming).

---

## 11. System Design

### Q1: Design a URL shortener service.

**Answer:**

**Requirements:**
- Shorten URLs (`POST /shorten` → returns short code)
- Redirect (`GET /:code` → 301 redirect to original URL)
- Analytics (click count, optional)
- High throughput (millions of redirects/day)

**Architecture:**

```
Client → Load Balancer → API Servers → Cache (Redis) → Database (PostgreSQL)
```

**URL generation strategy:**
```js
// Option 1: Base62 encoding of auto-increment ID
function encode(num) {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let result = '';
  while (num > 0) {
    result = chars[num % 62] + result;
    num = Math.floor(num / 62);
  }
  return result;
}
// ID 1000000 → encode(1000000) = "4c92" (4 chars)
// 62^7 ≈ 3.5 trillion combinations

// Option 2: Random + collision check
const { nanoid } = require('nanoid');
const code = nanoid(7); // random 7-char string
```

**Database schema:**
```sql
CREATE TABLE urls (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(10) UNIQUE NOT NULL,
  original_url TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  click_count BIGINT DEFAULT 0
);
CREATE INDEX idx_urls_code ON urls(code);
```

**Redirect flow (optimized):**
```js
app.get('/:code', async (req, res) => {
  const { code } = req.params;

  // 1. Check cache first
  let url = await redis.get(`url:${code}`);

  if (!url) {
    // 2. Cache miss → DB lookup
    const result = await db.query('SELECT original_url FROM urls WHERE code = $1', [code]);
    if (!result.rows[0]) return res.status(404).send('Not found');
    url = result.rows[0].original_url;
    await redis.setex(`url:${code}`, 86400, url); // cache for 24h
  }

  // 3. Async analytics (don't block redirect)
  analyticsQueue.add({ code, timestamp: Date.now(), ip: req.ip });

  res.redirect(301, url);
});
```

**Scaling considerations:**
- **Read-heavy (99% reads):** Heavy caching (Redis), read replicas
- **Write scaling:** Shard by code prefix, or use distributed ID generation (Snowflake)
- **Analytics:** Use a message queue → write to a time-series DB (not in the redirect hot path)

---

### Q2: How would you design a real-time chat system?

**Answer:**

**Components:**

```
Clients ←WebSocket→ Chat Servers ←Redis Pub/Sub→ Chat Servers
                          ↓                           ↓
                    Message Queue (Kafka)
                          ↓
                   Message Storage (Cassandra)
                   User/Room Storage (PostgreSQL)
                   File Storage (S3)
                   Search (Elasticsearch)
```

**Key design decisions:**

1. **Message delivery:** WebSockets for online users, push notifications for offline
2. **Message ordering:** Per-channel ordering using Kafka partitions (partition by channelId)
3. **Storage:** Cassandra for messages (optimized for write-heavy, time-series data), PostgreSQL for user/channel metadata
4. **Read receipts:** Stored as `(userId, channelId, lastReadMessageId)` — clients compute unread counts
5. **Presence:** Redis with TTL keys + heartbeat

```js
// Simplified message flow
socket.on('message:send', async (data) => {
  const message = {
    id: snowflakeId(),
    channelId: data.channelId,
    senderId: socket.user.id,
    content: data.content,
    timestamp: Date.now()
  };

  // Persist (async, via queue for reliability)
  await messageQueue.publish('chat.messages', message);

  // Broadcast to channel members (via Redis Pub/Sub for multi-server)
  redis.publish(`channel:${data.channelId}`, JSON.stringify(message));
});

// Each server subscribes to channels its connected users belong to
redis.subscribe(`channel:${channelId}`, (msg) => {
  const message = JSON.parse(msg);
  io.to(`channel:${channelId}`).emit('message:new', message);
});
```

---

## 12. TypeScript with Node.js

### Q1: How does TypeScript improve Node.js development at scale?

**Answer:**

**Key benefits:**
1. **Catch bugs at compile time** (typos, wrong argument types, missing properties)
2. **Self-documenting code** (types serve as documentation)
3. **Better IDE support** (autocomplete, refactoring, go-to-definition)
4. **Safer refactoring** (rename a field → compiler shows every place to update)
5. **Team coordination** (types as contracts between modules)

```ts
// Without TypeScript — runtime error in production
function processOrder(order) {
  return order.items.map(item => item.price * item.qty); // typo: qty vs quantity
}

// With TypeScript — caught at compile time
interface OrderItem {
  productId: string;
  price: number;
  quantity: number;
}

interface Order {
  id: string;
  items: OrderItem[];
  status: 'pending' | 'confirmed' | 'shipped';
}

function processOrder(order: Order): number[] {
  return order.items.map(item => item.price * item.qty);
  //                                             ^^^ Error: Property 'qty' does not exist
}
```

---

### Q2: Explain generics, utility types, and advanced TypeScript patterns used in Node.js backends.

**Answer:**

```ts
// 1. Generics — type-safe reusable code
interface Repository<T> {
  findById(id: string): Promise<T | null>;
  create(data: Omit<T, 'id' | 'createdAt'>): Promise<T>;
  update(id: string, data: Partial<T>): Promise<T>;
  delete(id: string): Promise<void>;
}

class UserRepository implements Repository<User> {
  async findById(id: string): Promise<User | null> {
    return db.query('SELECT * FROM users WHERE id = $1', [id]);
  }
  // ...
}

// 2. Utility types
type CreateUserDTO = Omit<User, 'id' | 'createdAt' | 'updatedAt'>;
type UpdateUserDTO = Partial<Pick<User, 'name' | 'email' | 'avatar'>>;
type PublicUser = Omit<User, 'password' | 'refreshToken'>;

// 3. Discriminated unions (great for event handling)
type AppEvent =
  | { type: 'USER_CREATED'; payload: { userId: string; email: string } }
  | { type: 'ORDER_PLACED'; payload: { orderId: string; total: number } }
  | { type: 'PAYMENT_FAILED'; payload: { orderId: string; reason: string } };

function handleEvent(event: AppEvent) {
  switch (event.type) {
    case 'USER_CREATED':
      // TypeScript knows payload has userId and email
      sendWelcomeEmail(event.payload.email);
      break;
    case 'ORDER_PLACED':
      // TypeScript knows payload has orderId and total
      reserveInventory(event.payload.orderId);
      break;
    case 'PAYMENT_FAILED':
      notifyUser(event.payload.reason);
      break;
  }
}

// 4. Type guards
function isApiError(error: unknown): error is { statusCode: number; message: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    'message' in error
  );
}

// 5. Template literal types
type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';
type ApiRoute = `/${string}`;
type RouteHandler = `${HttpMethod} ${ApiRoute}`;
// Valid: 'GET /users', 'POST /orders'
// Invalid: 'PATCH /users' (not in HttpMethod)

// 6. Branded types (prevent mixing IDs)
type UserId = string & { readonly __brand: 'UserId' };
type OrderId = string & { readonly __brand: 'OrderId' };

function getUser(id: UserId): Promise<User> { /* ... */ }
function getOrder(id: OrderId): Promise<Order> { /* ... */ }

const userId = 'abc' as UserId;
const orderId = 'xyz' as OrderId;
getUser(orderId); // Error! OrderId is not assignable to UserId
```

---

### Q3: How do you configure and structure a TypeScript Node.js project?

**Answer:**

```jsonc
// tsconfig.json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,                    // Enable all strict checks
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInImports": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "noUncheckedIndexedAccess": true,  // Array/object access returns T | undefined
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "paths": {
      "@/*": ["./src/*"]               // Path aliases
    }
  },
  "include": ["src"],
  "exclude": ["node_modules", "dist", "**/*.test.ts"]
}
```

**Project structure:**
```
src/
  config/          # Environment, constants
  modules/
    users/
      user.controller.ts
      user.service.ts
      user.repository.ts
      user.types.ts      # Module-specific types
      user.validation.ts  # Zod/Joi schemas
      __tests__/
  shared/
    middleware/
    errors/
    types/           # Shared types
    utils/
  app.ts
  server.ts
```

**Runtime validation with Zod (TypeScript-first):**
```ts
import { z } from 'zod';

const CreateUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(100),
});

// Infer TypeScript type from Zod schema (single source of truth)
type CreateUserDTO = z.infer<typeof CreateUserSchema>;

// Express middleware
function validate(schema: z.ZodSchema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ errors: result.error.flatten() });
    }
    req.body = result.data; // typed and validated
    next();
  };
}

app.post('/api/users', validate(CreateUserSchema), userController.create);
```

---

## Quick-Fire Questions (Commonly Asked)

### What is middleware in Express?
A function with `(req, res, next)` signature that sits in the request pipeline. It can modify the request/response, end the cycle, or call `next()` to pass control to the next middleware.

### What is `package-lock.json` for?
Locks exact dependency versions (including transitive) for deterministic installs. Always commit it. Use `npm ci` in CI/CD (installs from lockfile only).

### What is the difference between `dependencies` and `devDependencies`?
`dependencies` are needed at runtime (express, pg). `devDependencies` are for development only (jest, typescript, eslint). `npm ci --only=production` skips devDependencies.

### How does `require()` resolve modules?
1. Core modules (`fs`, `path`) — built-in
2. `./` or `../` — relative file path
3. `node_modules/` — walks up directory tree until found
4. Cached after first load (`require.cache`)

### What is `EventEmitter`?
The core pub/sub pattern in Node.js. Most built-in modules (`http`, `fs`, `stream`) inherit from it. Key methods: `.on()`, `.once()`, `.emit()`, `.removeListener()`.

### Explain `Buffer` in Node.js.
A fixed-size chunk of raw binary data (allocated outside V8 heap). Used for I/O operations (file system, network, crypto). Created with `Buffer.from()`, `Buffer.alloc()`. Never use `Buffer.allocUnsafe()` unless you immediately overwrite all bytes.

### What are environment variables best practices?
- Use `dotenv` for local development only
- Validate all env vars at startup (fail fast)
- Never log sensitive env vars
- Use different `.env` files per environment (`.env.local`, `.env.test`)
- In production, inject via orchestrator (K8s secrets, AWS SSM)

```js
// Validate at startup
const requiredEnvVars = ['DATABASE_URL', 'JWT_SECRET', 'REDIS_URL'];
for (const envVar of requiredEnvVars) {
  if (!process.env[envVar]) {
    console.error(`Missing required env var: ${envVar}`);
    process.exit(1);
  }
}
```

---

**Good luck with your interview!**
