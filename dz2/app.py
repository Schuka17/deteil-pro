import hmac
import json
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
from datetime import date, datetime, timezone
from pathlib import Path

import requests
from flask import Flask, request, send_file
from waitress import serve

ROOT = Path(__file__).resolve().parent
SERVICES = ("Полировка кузова", "Химчистка салона", "Защита кузова")
SECRET = os.environ.get("HOOK_SECRET") or secrets.token_hex(32)
public = Flask("form", static_folder=None)
agent = Flask("agent", static_folder=None)
public.config["MAX_CONTENT_LENGTH"] = 8192


def database():
    return sqlite3.connect(ROOT / "bookings.sqlite", timeout=10)


def prepare():
    with database() as db:
        db.execute("CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY, data TEXT, status TEXT)")
        db.execute("CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, body TEXT, sent INTEGER DEFAULT 0)")


def enqueue(db, number, fields, status):
    total = db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0]
    event = dict(fields, id=number, time=datetime.now(timezone.utc).isoformat(), total=total, status=status)
    db.execute("INSERT INTO events(body) VALUES (?)", (json.dumps(event, ensure_ascii=False),))


@public.get("/")
def home():
    return send_file(ROOT / "index.html")


@public.post("/book")
def book():
    data = request.get_json(silent=True)
    keys = ("name", "email", "service", "date")
    if not isinstance(data, dict) or not all(isinstance(data.get(k), str) for k in keys):
        return {"error": "Заполни все четыре поля."}, 400
    fields = {k: data[k].strip() for k in keys}
    try:
        if date.fromisoformat(fields["date"]).isoformat() != fields["date"]:
            raise ValueError()
    except ValueError:
        return {"error": "Проверь дату визита."}, 400
    if not 1 <= len(fields["name"]) <= 100 or not fields["name"].isprintable():
        return {"error": "Проверь имя."}, 400
    if fields["service"] not in SERVICES or not re.fullmatch(r"[a-zA-Z0-9._+%-]{1,108}@example\.com", fields["email"]):
        return {"error": "Проверь услугу и тестовый email на example.com."}, 400
    with database() as db:
        number = db.execute("INSERT INTO bookings(data,status) VALUES (?,?)", (json.dumps(fields), "Новая")).lastrowid
        enqueue(db, number, fields, "Новая")
    return {"id": number}, 201


@agent.post("/event")
def react():
    if not hmac.compare_digest(request.headers.get("X-Key", "").encode(), SECRET.encode()):
        return {}, 403
    e = request.get_json()
    # Only the allowlisted service enters the model prompt. No tools are attached.
    if e["service"] not in SERVICES:
        return {}, 400
    model = requests.post("http://127.0.0.1:11434/api/generate", json={
        "model": "qwen2.5:1.5b", "stream": False, "keep_alive": "10m",
        "prompt": "Одним коротким предложением на русском объясни пользу услуги: " + e["service"],
        "options": {"num_predict": 55}}, timeout=45)
    model.raise_for_status()
    note = model.json()["response"].strip()
    message = (f"Заявка №{e['id']} · {e['status']}\nИмя: «{e['name']}»\n"
               f"{e['service']} · {e['date']}\nПочта: {e['email']}\n"
               f"Всего участников: {e['total']}\n\n{note}")
    response = requests.post("https://api.telegram.org/bot" + os.environ["BOT_TOKEN"] + "/sendMessage",
                             json={"chat_id": os.environ["CHAT_ID"], "text": message}, timeout=8)
    if not response.ok:
        return {"error": "Telegram"}, 502
    return {"ok": True}


def deliver():
    while True:
        with database() as db:
            row = db.execute("SELECT seq,body FROM events WHERE sent=0 ORDER BY seq LIMIT 1").fetchone()
        if row:
            try:
                reply = requests.post("http://127.0.0.1:8791/event", data=row[1].encode(),
                                      headers={"Content-Type": "application/json", "X-Key": SECRET}, timeout=58)
                reply.raise_for_status()
                with database() as db:
                    db.execute("UPDATE events SET sent=1 WHERE seq=?", (row[0],))
                continue
            except requests.RequestException:
                print("Доставка ожидает повтора. Проверь Ollama и Telegram.", flush=True)
        time.sleep(2)


if __name__ == "__main__":
    prepare()
    if len(sys.argv) == 3 and sys.argv[1] == "confirm":
        with database() as db:
            changed = db.execute("UPDATE bookings SET status='Подтверждена' WHERE id=? AND status='Новая'", (sys.argv[2],))
            if changed.rowcount:
                number, data = db.execute("SELECT id,data FROM bookings WHERE id=?", (sys.argv[2],)).fetchone()
                enqueue(db, number, json.loads(data), "Подтверждена")
            else:
                sys.exit("Нет новой заявки с таким номером.")
    else:
        if not all(os.environ.get(k) for k in ("BOT_TOKEN", "CHAT_ID")):
            sys.exit("Задай BOT_TOKEN и CHAT_ID в PowerShell.")
        threading.Thread(target=serve, args=(agent,), kwargs={"host": "127.0.0.1", "port": 8791}, daemon=True).start()
        threading.Thread(target=deliver, daemon=True).start()
        serve(public, host="0.0.0.0", port=8080)
