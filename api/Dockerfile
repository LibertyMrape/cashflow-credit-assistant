FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SAMPLES_DIR=/srv/data/samples \
    DATABASE_PATH=/srv/state/cashflow-credit.db

WORKDIR /srv/api
COPY api/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY api/app ./app
COPY api/scripts ./scripts
COPY data/samples /srv/data/samples

RUN useradd --create-home appuser && mkdir -p /srv/state && chown appuser:appuser /srv/state
USER appuser

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
