FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
# CPU-only torch keeps the image small; drop this line to run without the AI model.
RUN pip install --no-cache-dir -r requirements.txt torch torchvision --extra-index-url https://download.pytorch.org/whl/cpu
COPY app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
