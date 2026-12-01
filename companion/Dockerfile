FROM node:24-alpine
WORKDIR /app
COPY server.mjs classify.mjs artwork.mjs state.mjs screenscraper.mjs profiles.mjs saves.mjs grouping.mjs .
RUN mkdir /state && chown node:node /state
USER node
ENV LIBRARY_DIR=/library LIBRARY_STATE_DIR=/state BIND_HOST=0.0.0.0 PORT=8787
EXPOSE 8787
CMD ["node","server.mjs"]
