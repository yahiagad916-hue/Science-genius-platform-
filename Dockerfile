FROM node:22-slim
WORKDIR /app
ENV PORT=7860 \
    HOST=0.0.0.0 \
    NODE_ENV=production
COPY . .
RUN mkdir -p data uploads/homework uploads/sheets uploads/videos \
 && chown -R node:node /app
USER node
EXPOSE 7860
CMD ["node", "server.js"]
