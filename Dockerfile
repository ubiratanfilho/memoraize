FROM node:24-bookworm-slim AS client
WORKDIR /build
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts LICENSE.txt ./
COPY public/ public/
COPY src/ src/
RUN npm run build

FROM python:3.13-slim-bookworm
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY api/ api/
COPY backend/ backend/
COPY db/ db/
COPY docker/serve.py LICENSE.txt ./
COPY --from=client /build/dist dist/
USER 10001:10001
CMD ["python", "serve.py"]
