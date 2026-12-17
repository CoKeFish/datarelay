# The browser that opens pages for DataRelay. Build it from the repository root, after
# `npm run server:build`. The version of the image and of the package must be the same.
FROM mcr.microsoft.com/playwright:v1.66.0-noble
WORKDIR /srv
RUN npm install --omit=dev --no-audit --no-fund playwright-core@1.66.0
COPY build/browser.cjs ./
USER pwuser
ENV PORT=8090 HOST=0.0.0.0
CMD ["node", "browser.cjs"]
