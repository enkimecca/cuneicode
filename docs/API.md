# Cuneicode Verification API

REST API for exact arithmetic verification. Every result is mathematically exact — no floating-point approximation.

## Quick start

```bash
npm install -g cuneicode
cune api  # starts on port 3001
```

## Endpoints

### POST /verify

Evaluate a Cuneicode expression and return the exact result.

```bash
curl -X POST http://localhost:3001/verify \
  -H "Content-Type: application/json" \
  -d '{"expr": "0.1 + 0.2 == 0.3"}'
```

Response:
```json
{"ok": true, "result": "true", "exact": true, "ms": 2}
```

For multi-line code, use the `code` field:
```json
{"code": "mark x = 1/3 + 1/3 + 1/3\ninscribe x == 1"}
```

### POST /verify/batch

Evaluate multiple expressions in one request.

```bash
curl -X POST http://localhost:3001/verify/batch \
  -H "Content-Type: application/json" \
  -d '{"expressions": ["0.1 + 0.2", "1/3 + 2/3", "2 ** 64"]}'
```

### POST /compare

Check if two expressions are exactly equal.

```bash
curl -X POST http://localhost:3001/compare \
  -H "Content-Type: application/json" \
  -d '{"a": "0.1 + 0.2", "b": "0.3"}'
```

Response:
```json
{"ok": true, "equal": true, "exact": true, "ms": 1}
```

### POST /quantum/verify

Verify quantum gate identities.

```bash
curl -X POST http://localhost:3001/quantum/verify \
  -H "Content-Type: application/json" \
  -d '{"gate": "H", "expected": "I"}'
```

Response:
```json
{"ok": true, "verified": true, "identity": "H² = I", "exact": true}
```

### POST /financial/calc

Financial calculations with exact rational arithmetic.

```bash
curl -X POST http://localhost:3001/financial/calc \
  -H "Content-Type: application/json" \
  -d '{"expr": "compound(10000, 1/20, 10)", "code": "chisel compound(p,r,y){mark x=p\ncycle i from 1 to y{x=x*(1+r)}\ngive x}\ninscribe compound(10000,1/20,10)"}'
```

### POST /crypto/verify

Cryptographic verification with exact BigInt arithmetic.

```bash
curl -X POST http://localhost:3001/crypto/verify \
  -H "Content-Type: application/json" \
  -d '{"number": 104729}'
```

### GET /health

```json
{"status": "ok", "version": "1.2.0", "uptime": 3600}
```

### GET /stats

```json
{"requests": 1542, "errors": 3, "uptime": 3600, "version": "1.2.0"}
```

## Rate limits

No built-in rate limiting. Add your own via nginx, Cloudflare, or API gateway. Default `maxSteps` is 500,000 per request (prevents infinite loops).

## Deployment

```bash
# Direct
node api/server.js 3001

# Docker (create your own Dockerfile)
FROM node:18-alpine
COPY . /app
WORKDIR /app
EXPOSE 3001
CMD ["node", "api/server.js"]

# PM2
pm2 start api/server.js --name cuneicode-api
```
