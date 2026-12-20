# The agent that writes recipes for DataRelay: the Codex CLI behind a small HTTP service.
# Build it from the repository root, after `npm run server:build`.
FROM node:22-alpine
WORKDIR /srv
RUN npm install --global --no-audit --no-fund @openai/codex@0.179.0
COPY build/agent.cjs ./
# Holds the session of the operator. Nothing else is kept.
RUN mkdir /codex && chown 1000:1000 /codex
USER 1000:1000
ENV PORT=8091 HOST=0.0.0.0 CODEX_HOME=/codex HOME=/tmp
CMD ["node", "agent.cjs"]
