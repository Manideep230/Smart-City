import requests
BASE_URL = 'http://localhost:5000/api'
criminal_id = "6a0071ed64949a50d55b7837"
url = f"{BASE_URL}/criminals/{criminal_id}/process-frames"
print("Requesting URL:", url)
r = requests.post(url)
print("Status Code:", r.status_code)
print("Response:", r.text)
url2 = f"{BASE_URL}/criminals/{criminal_id}"
print("Requesting URL:", url2)
r2 = requests.delete(url2)
print("Status Code:", r2.status_code)
print("Response:", r2.text)
