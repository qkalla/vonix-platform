FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py .

ENV BIOMETRICAL_VERIFY_API_KEY="" \
    BIOMETRICAL_VERIFY_SIGNING_KEY=""

EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
