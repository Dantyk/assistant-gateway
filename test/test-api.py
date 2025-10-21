#!/usr/bin/env python3
import requests
import json

url = "http://localhost:7777/api/command"
payload = {"input": "kids report top 3"}

response = requests.post(url, json=payload)
print("Status:", response.status_code)
print("Response:", json.dumps(response.json(), indent=2, ensure_ascii=False))
