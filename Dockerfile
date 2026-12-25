# Lo que se instala y se compila sirve en cualquier procesador: se hace una vez, sin emular.
FROM --platform=$BUILDPLATFORM node:26-slim AS construccion
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY paquetes/nucleo/package.json paquetes/nucleo/
COPY paquetes/servidor/package.json paquetes/servidor/
COPY paquetes/web/package.json paquetes/web/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production PUERTO=3000 CARPETA_DATOS=/datos
RUN mkdir /datos && chown node:node /datos
COPY --from=construccion /app/package.json /app/LICENSE ./
COPY --from=construccion /app/node_modules ./node_modules
COPY --from=construccion /app/paquetes ./paquetes
RUN chmod +x paquetes/servidor/src/comandos.ts \
  && ln -s /app/paquetes/servidor/src/comandos.ts /usr/local/bin/esquemia
USER node
VOLUME /datos
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://localhost:' + process.env.PUERTO + '/api/salud').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "paquetes/servidor/src/index.ts"]
