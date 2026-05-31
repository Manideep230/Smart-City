import requests
import base64
import time

# Create a dummy image
img_data = b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82'
b64 = base64.b64encode(img_data).decode('utf-8')

# Login
res = requests.post("http://localhost:5000/api/auth/login", json={"email": "admin@criminalwatch.com", "password": "admin123"})
if res.status_code != 200:
    print("Login failed:", res.text)
    exit()

token = res.json()["token"]
headers = {"Authorization": f"Bearer {token}"}

# Create criminal
payload = {
    "name": "Test Criminal",
    "crimes": ["Test"],
    "contact_details": {},
    "date_of_entry": "2024-01-01",
    "date_of_exit": "Unknown",
    "status": "in_jail",
    "main_photo": b64,
    "additional_details": {}
}

res = requests.post("http://localhost:5000/api/criminals/", json=payload, headers=headers)
print("Create response:", res.status_code, res.text)

if res.status_code == 201:
    c_id = res.json()["id"]
    # Fetch criminal
    res2 = requests.get(f"http://localhost:5000/api/criminals/{c_id}", headers=headers)
    print("Get response:", res2.status_code)
    data = res2.json()
    print("Photo matches?", data.get("main_photo") == b64)
