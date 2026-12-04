from fastapi import FastAPI

app = FastAPI(
    title="ShelfSignal API",
    description="Catches inventory and delivery anomalies across store locations.",
    version="0.1.0",
)


@app.get("/health")
def health():
    return {"status": "ok"}