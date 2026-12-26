FROM node:20-alpine
WORKDIR /app
COPY . .
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0
EXPOSE 8080
CMD ["node", "server/server.mjs"]
