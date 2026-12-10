FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# AI inference is optional. Build with:  --build-arg WITH_ML=true  once you have a trained model.
ARG WITH_ML=false
RUN if [ "$WITH_ML" = "true" ]; then \
      pip install --no-cache-dir torch torchvision --extra-index-url https://download.pytorch.org/whl/cpu; \
    fi

COPY app ./app
ENV PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
