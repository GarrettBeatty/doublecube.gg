FROM debian:bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends gnubg-no-gui python3 ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY container/server.py /app/server.py

EXPOSE 8080
CMD ["python3", "/app/server.py"]
