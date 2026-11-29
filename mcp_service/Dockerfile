FROM python:3.11-slim
WORKDIR /srv/mcp
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd -r -u 10001 mcp
COPY server.py provider.py headers.py ./
USER mcp
CMD ["sh", "-c", "exec uvicorn server:create_app --factory --host 0.0.0.0 --port ${PORT:-8080} --no-access-log"]
