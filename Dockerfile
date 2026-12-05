# Swaad has zero npm dependencies, so the image is just Node 22 + the source.
FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY data ./data
COPY public ./public
ENV NODE_ENV=production PORT=3000 DATA_DIR=/app/storage
RUN mkdir -p /app/storage && chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/config').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]
