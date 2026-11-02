"""
Admin commands (accounts are created here, the UI has no sign-up page).

  python manage.py create-user NAME            # asks for the password
  python manage.py list-users
  python manage.py import-csv NVDA stock_price_predictV2/data/NVDA.csv    # offline data load
  python manage.py fetch NVDA                  # download ~5 years from Yahoo Finance
  python manage.py demo                        # (optional) the default account already exists after `python run.py`
"""
import argparse
import getpass
import sys

from app import config, model_adapter as model

DEMO_USER, DEMO_PASS = config.DEFAULT_USER, config.DEFAULT_PASSWORD


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create-user"); c.add_argument("name"); c.add_argument("--password")
    sub.add_parser("list-users")
    i = sub.add_parser("import-csv"); i.add_argument("ticker"); i.add_argument("path")
    f = sub.add_parser("fetch"); f.add_argument("ticker")
    sub.add_parser("demo")
    a = p.parse_args()

    model.init()
    try:
        if a.cmd == "create-user":
            pw = a.password or getpass.getpass("Password (min 6 chars): ")
            print("Created account", model.create_account(a.name, pw), "for", a.name)
        elif a.cmd == "list-users":
            for u in model.list_accounts():
                print(u["accID"], u["name"])
        elif a.cmd == "import-csv":
            print(model.import_csv(a.ticker, a.path))
        elif a.cmd == "fetch":
            print(model.fetch_history(a.ticker))
        elif a.cmd == "demo":
            csv = config.MODEL_DIR / "data" / "NVDA.csv"
            print("Imported:", model.import_csv("NVDA", csv))
            try:
                acc = model.create_account(DEMO_USER, DEMO_PASS)
            except ValueError:
                acc = model.login(DEMO_USER, DEMO_PASS)
            model.add_stock(acc, "NVDA")
            print(f"Demo ready. Sign in with  {DEMO_USER} / {DEMO_PASS}  (change it from the Account page).")
    except ValueError as exc:
        sys.exit(f"Error: {exc}")


if __name__ == "__main__":
    main()
