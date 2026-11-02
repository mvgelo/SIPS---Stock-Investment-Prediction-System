"""Start the web app:  python run.py   ->  http://127.0.0.1:5000"""
from app import create_app, config

app = create_app()

if __name__ == "__main__":
    print(f"\n  SIPS running at http://{config.HOST}:{config.PORT}\n")
    app.run(host=config.HOST, port=config.PORT, threaded=True, debug=False)
