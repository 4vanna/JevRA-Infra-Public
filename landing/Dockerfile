FROM node:22-alpine AS builder

WORKDIR /app

ARG VITE_DMG_ARM64_URL=""
ARG VITE_DMG_X64_URL=""
ARG VITE_WIN_X64_URL=""
ARG VITE_WEB_APP_URL="https://jevra.example.com"

ENV VITE_DMG_ARM64_URL=$VITE_DMG_ARM64_URL \
    VITE_DMG_X64_URL=$VITE_DMG_X64_URL \
    VITE_WIN_X64_URL=$VITE_WIN_X64_URL \
    VITE_WEB_APP_URL=$VITE_WEB_APP_URL

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM nginx:stable-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 15-landing-auth.sh /docker-entrypoint.d/15-landing-auth.sh
COPY downloads/ /usr/share/nginx/html/downloads/
RUN rm -f /usr/share/nginx/html/downloads/.gitkeep
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
