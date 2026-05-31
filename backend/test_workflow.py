import requests
import json
import base64
import numpy as np
import cv2

BASE_URL = 'http://localhost:5000/api'
email = 'admin@criminalwatch.com'
password = 'admin123'

print("[TEST] 1. Logging in...")
r = requests.post(f"{BASE_URL}/auth/login", json={"email": email, "password": password})
if r.status_code == 200:
    token = r.json().get('token')
    print("  -> SUCCESS")
else:
    print("  -> FAILED", r.text)
    exit(1)

headers = {"Authorization": f"Bearer {token}"}

print("\n[TEST] 2. Registering Criminal...")
payload = {
    "name": "Test Criminal",
    "crimes": ["Theft"],
    "contact_details": {},
    "date_of_entry": "2026-05-10",
    "status": "in_jail",
    "main_photo": "base64dummy"
}
r = requests.post(f"{BASE_URL}/criminals/", json=payload, headers=headers)
if r.status_code == 201:
    criminal_id = r.json().get('id')
    print(f"  -> SUCCESS (ID: {criminal_id})")
else:
    print("  -> FAILED", r.text)
    exit(1)

print("\n[TEST] 3. Processing 15s AI Frames...")
# We will use an empty frame for now, expecting a "Only 0 valid encodings found" message, which means the route works.
img = np.zeros((480, 640, 3), dtype=np.uint8)
_, buffer = cv2.imencode('.jpg', img)
b64 = base64.b64encode(buffer).decode('utf-8')

r = requests.post(f"{BASE_URL}/criminals/{criminal_id}/process-frames", json={"frames": [b64] * 5}, headers=headers)
if r.status_code in [200, 400]:
    print(f"  -> SUCCESS (Route reached, returned {r.status_code}: {r.json()})")
else:
    print("  -> FAILED", r.text)

print("\n[TEST] 4. Getting Cameras to Start Monitor...")
r = requests.get(f"{BASE_URL}/cameras/", headers=headers)
if r.status_code == 200 and len(r.json()) > 0:
    camera_id = r.json()[0]['id']
    print(f"  -> SUCCESS (Found camera: {camera_id})")
    
    # Try starting monitor
    print("\n[TEST] 5. Starting Camera Monitor...")
    r2 = requests.post(f"{BASE_URL}/cameras/{camera_id}/start-monitor", headers=headers)
    print(f"  -> Returned {r2.status_code}: {r2.text}")
    
    print("\n[TEST] 6. Stopping Camera Monitor...")
    r3 = requests.post(f"{BASE_URL}/cameras/{camera_id}/stop-monitor", headers=headers)
    print(f"  -> Returned {r3.status_code}: {r3.text}")
else:
    print("  -> FAILED to get cameras or no cameras found")

print("\n[TEST] 7. Deleting Criminal...")
r = requests.delete(f"{BASE_URL}/criminals/{criminal_id}", headers=headers)
if r.status_code == 200:
    print("  -> SUCCESS")
else:
    print("  -> FAILED", r.text)

print("\nAll backend integration tests completed.")
