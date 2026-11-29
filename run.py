from app import create_app, config

app = create_app()

if __name__ == "__main__":
    print(f"\n  SIPS running at http://{config.HOST}:{config.PORT}\n")
    app.run(host=config.HOST, port=config.PORT, threaded=True, debug=False)
