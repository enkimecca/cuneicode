FROM node:18-alpine
LABEL maintainer="sinchan@sinchancybersecurity.com"
LABEL description="Cuneicode Verification API — exact rational arithmetic"
WORKDIR /app
COPY package.json ./
COPY lib/ ./lib/
COPY bin/ ./bin/
COPY api/ ./api/
COPY bootstrap/ ./bootstrap/
COPY docs/ ./docs/
COPY examples/ ./examples/
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s CMD wget -q -O- http://localhost:3001/health || exit 1
CMD ["node", "api/server.js"]
