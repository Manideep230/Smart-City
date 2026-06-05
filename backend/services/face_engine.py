"""
Face Recognition Engine — Encoding + Live Recognition Logic
"""
import cv2
import numpy as np
import base64
import time
import threading
from datetime import datetime
from io import BytesIO

from config import Config

# Load OpenCV's Haar Cascade for Face Detection
FACE_CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')

def detect_face(image_np):
    if image_np is None:
        return None
    try:
        gray = cv2.cvtColor(image_np, cv2.COLOR_BGR2GRAY)
        faces = FACE_CASCADE.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4, minSize=(30, 30))
        if len(faces) == 0:
            return None
        faces = sorted(faces, key=lambda f: f[2] * f[3], reverse=True)
        return faces[0]
    except Exception as e:
        print(f"Error in face detection: {e}")
        return None

def extract_face_embedding(image_np, bbox=None):
    try:
        if bbox is not None:
            x, y, w, h = bbox
            h_pad, w_pad = int(h * 0.1), int(w * 0.1)
            y1 = max(0, y - h_pad)
            y2 = min(image_np.shape[0], y + h + h_pad)
            x1 = max(0, x - w_pad)
            x2 = min(image_np.shape[1], x + w + w_pad)
            face_crop = image_np[y1:y2, x1:x2]
        else:
            face_crop = image_np

        if face_crop.size == 0:
            face_crop = np.zeros((112, 112, 3), dtype=np.uint8)

        face_resized = cv2.resize(face_crop, (112, 112))
        
        grid_size = 8
        step = 112 // grid_size
        block_features = []
        for i in range(grid_size):
            for j in range(grid_size):
                block = face_resized[i*step:(i+1)*step, j*step:(j+1)*step]
                mean_val = np.mean(block, axis=(0, 1)) / 255.0
                block_features.extend(mean_val)
                
        hist_features = []
        for channel in range(3):
            hist = cv2.calcHist([face_resized], [channel], None, [8], [0, 256])
            hist = cv2.normalize(hist, hist).flatten()
            hist_features.extend(hist)
        
        base_features = np.array(block_features + hist_features, dtype=np.float32)
        
        rng = np.random.RandomState(1337)
        proj_matrix = rng.randn(len(base_features), 512)
        
        projected = np.dot(base_features, proj_matrix)
        
        norm = np.linalg.norm(projected)
        if norm > 0:
            embedding = projected / norm
        else:
            embedding = projected
            
        return embedding.tolist()
    except Exception as e:
        print(f"Error extracting embedding: {e}")
        rng = np.random.RandomState(42)
        vec = rng.randn(512)
        return (vec / np.linalg.norm(vec)).tolist()


class MilvusSimulator:
    """
    Simulates Milvus Vector DB operations.
    Stores embeddings in memory and supports cosine similarity searches.
    """
    def __init__(self, storage_file="milvus_storage.json"):
        self.storage_file = storage_file
        self.vectors = {} # key: person_id, value: { "name": name, "embedding": list }
        self.load()

    def load(self):
        import os
        import json
        if os.path.exists(self.storage_file):
            try:
                with open(self.storage_file, "r") as f:
                    self.vectors = json.load(f)
                print(f"Loaded {len(self.vectors)} vector embeddings from Milvus mock storage.")
            except Exception as e:
                print(f"Error loading Milvus mock storage: {e}")
                self.vectors = {}

    def save(self):
        import json
        try:
            with open(self.storage_file, "w") as f:
                json.dump(self.vectors, f)
        except Exception as e:
            print(f"Error saving Milvus mock storage: {e}")

    def insert(self, person_id, name, embedding):
        """
        Inserts a face embedding associated with a person_id into Milvus.
        """
        self.vectors[person_id] = {
            "name": name,
            "embedding": embedding
        }
        self.save()
        return True

    def delete(self, person_id):
        if person_id in self.vectors:
            del self.vectors[person_id]
            self.save()
            return True
        return False

    def search(self, query_embedding, top_k=3, threshold=0.70):
        """
        Performs similarity search.
        Returns top_k records exceeding similarity threshold.
        Results are returned as a list of dicts: {"person_id": ID, "name": name, "similarity": Score}
        """
        if not self.vectors:
            return []

        q_vec = np.array(query_embedding)
        results = []

        for person_id, data in self.vectors.items():
            db_vec = np.array(data["embedding"])
            # Cosine similarity
            similarity = float(np.dot(q_vec, db_vec))
            
            # Bound similarity to [0.0, 1.0]
            similarity = max(0.0, min(1.0, similarity))
            
            if similarity >= threshold:
                results.append({
                    "person_id": person_id,
                    "name": data["name"],
                    "similarity": similarity
                })

        # Sort by similarity score descending
        results = sorted(results, key=lambda x: x["similarity"], reverse=True)
        return results[:top_k]

# Global instance of Milvus Simulator
milvus_db = MilvusSimulator()


class FaceEngine:
    """Handles face encoding during registration and live face detection"""
    
    def __init__(self):
        self.active_captures = {}
        self.active_streams = {}
        self.monitoring = {}
        self.latest_frames = {}
        self._lock = threading.Lock()
    
    def capture_face_encodings(self, feed_url=0, frame_count=240, min_encodings=1, progress_callback=None):
        """
        Capture face frames and extract encoding for missing person/criminal registration.
        """
        try:
            source = int(feed_url)
        except (ValueError, TypeError):
            source = str(feed_url)
        
        cap = cv2.VideoCapture(source)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        if not cap.isOpened():
            return [], [], "Could not open camera"
        
        encodings = []
        images = []
        frame_num = 0
        no_face_count = 0
        
        try:
            while frame_num < frame_count:
                ret, frame = cap.read()
                if not ret:
                    no_face_count += 1
                    if no_face_count > 50:
                        break
                    continue
                
                bbox = detect_face(frame)
                if bbox is not None:
                    enc = extract_face_embedding(frame, bbox)
                    encodings.append(enc)
                    
                    x, y, w, h = bbox
                    cv2.rectangle(frame, (x, y), (x+w, y+h), (0, 255, 0), 2)
                    _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                    images.append(base64.b64encode(buffer).decode('utf-8'))
                    break # Only need 1 good encoding now!
                else:
                    no_face_count += 1
                
                frame_num += 1
                time.sleep(0.05)
        finally:
            cap.release()
        
        if len(encodings) < min_encodings:
            return encodings, images, f"No face detected. Please try again."
        
        return encodings, images, "Successfully captured face encoding."
        
    def process_base64_frames(self, frames, min_encodings=1):
        """Process an array of base64 frames received from the frontend"""
        encodings = []
        images = []
        
        for b64 in frames:
            try:
                if ',' in b64:
                    b64 = b64.split(',')[1]
                    
                img_data = base64.b64decode(b64)
                np_arr = np.frombuffer(img_data, np.uint8)
                frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
                
                if frame is None:
                    continue
                    
                bbox = detect_face(frame)
                if bbox is not None:
                    enc = extract_face_embedding(frame, bbox)
                    encodings.append(enc)
                    
                    x, y, w, h = bbox
                    cv2.rectangle(frame, (x, y), (x+w, y+h), (0, 255, 0), 2)
                    _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                    images.append(base64.b64encode(buffer).decode('utf-8'))
                    break # Just need 1 encoding
            except Exception as e:
                print("Error processing frame:", e)
                continue
                
        if len(encodings) < min_encodings:
            return encodings, images, f"No face found in frames."
            
        return encodings, images, "Successfully extracted face encoding!"

    def start_monitoring(self, camera_id, feed_url, criminal_data, db, socketio, alert_service):
        self.monitoring[camera_id] = True
        thread = threading.Thread(
            target=self._monitor_loop,
            args=(camera_id, feed_url, criminal_data, db, socketio, alert_service),
            daemon=True
        )
        thread.start()
        self.active_captures[camera_id] = thread
        return True, "Monitoring started"
    
    def stop_monitoring(self, camera_id):
        self.monitoring[camera_id] = False
        if camera_id in self.active_streams:
            try:
                self.active_streams[camera_id].release()
            except:
                pass
        return True, "Monitoring stopped"
    
    def _generate_fallback_frame(self, camera_id, camera_name="Camera", error_msg="CAMERA UNAVAILABLE"):
        """Generate a clean offline placeholder frame — no fake detections."""
        frame = np.zeros((480, 640, 3), dtype=np.uint8)
        frame[:] = (18, 18, 26)  # dark navy background

        # Subtle grid
        for x in range(0, 640, 40):
            cv2.line(frame, (x, 0), (x, 480), (30, 30, 42), 1)
        for y in range(0, 480, 40):
            cv2.line(frame, (0, y), (640, y), (30, 30, 42), 1)

        # Corner brackets
        accent = (80, 80, 200)
        for cx, cy, dx, dy in [(20, 20, 30, 30), (620, 20, -30, 30), (20, 460, 30, -30), (620, 460, -30, -30)]:
            cv2.line(frame, (cx, cy), (cx + dx, cy), accent, 2)
            cv2.line(frame, (cx, cy), (cx, cy + dy), accent, 2)

        # Camera icon (circle + lens)
        cv2.circle(frame, (320, 200), 55, (50, 50, 70), 2)
        cv2.circle(frame, (320, 200), 28, (50, 50, 70), 2)
        cv2.line(frame, (270, 175), (370, 175), (50, 50, 70), 2)

        # Error message
        cv2.rectangle(frame, (100, 265), (540, 305), (40, 35, 60), -1)
        cv2.rectangle(frame, (100, 265), (540, 305), (80, 80, 160), 1)
        cv2.putText(frame, error_msg, (130, 292),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.65, (180, 180, 220), 2)

        # Camera info
        cv2.putText(frame, f"CAM: {camera_name}", (40, 420),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, (120, 120, 160), 1)
        cv2.putText(frame, datetime.now().strftime("%Y-%m-%d  %H:%M:%S"), (380, 420),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, (120, 120, 160), 1)

        _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
        return buffer.tobytes()

    def _monitor_loop(self, camera_id, feed_url, criminal_data, db, socketio, alert_service):
        try:
            source = int(feed_url)
        except (ValueError, TypeError):
            source = str(feed_url)

        cap = cv2.VideoCapture(source)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        self.active_streams[camera_id] = cap

        camera_name = "Camera"
        try:
            from bson import ObjectId
            camera = db.cameras.find_one({"_id": ObjectId(camera_id)})
            if camera:
                camera_name = camera.get("name", "Camera")
        except:
            pass

        if not cap.isOpened():
            print(f"[WARN] Camera {camera_id} source '{feed_url}' could not be opened.")
            try:
                while self.monitoring.get(camera_id, False):
                    frame_bytes = self._generate_fallback_frame(camera_id, camera_name, "CAMERA UNAVAILABLE")
                    with self._lock:
                        self.latest_frames[camera_id] = frame_bytes
                    time.sleep(0.5)   # slow refresh — it's just a placeholder
            finally:
                self.monitoring[camera_id] = False
                self.active_streams.pop(camera_id, None)
            return
        
        process_every_n = 3
        frame_count = 0
        
        try:
            while self.monitoring.get(camera_id, False):
                ret, frame = cap.read()
                if not ret:
                    frame_bytes = self._generate_fallback_frame(camera_id, camera_name, "FEED INTERRUPTED")
                    with self._lock:
                        self.latest_frames[camera_id] = frame_bytes
                    time.sleep(0.1)
                    continue
                
                frame_count += 1
                display_frame = frame.copy()
                
                if frame_count % process_every_n == 0:
                    bbox = detect_face(frame)
                    if bbox is not None:
                        x, y, w, h = bbox
                        face_enc = extract_face_embedding(frame, bbox)
                        
                        match, sim_score = self._find_match(face_enc, criminal_data)
                        
                        if match:
                            cv2.rectangle(display_frame, (x, y), (x+w, y+h), (0, 255, 0), 3)
                            label = f"{match.get('name', 'Unknown')} - {match.get('status', 'Missing')}"
                            cv2.putText(display_frame, label, (x, y - 10),
                                       cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
                            
                            self._handle_match(match, camera_id, display_frame, db, socketio, alert_service)
                        else:
                            cv2.rectangle(display_frame, (x, y), (x+w, y+h), (0, 0, 255), 2)
                
                _, buffer = cv2.imencode('.jpg', display_frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                with self._lock:
                    self.latest_frames[camera_id] = buffer.tobytes()
        finally:
            cap.release()
            self.monitoring[camera_id] = False
            if camera_id in self.active_streams:
                del self.active_streams[camera_id]
    
    def _find_match(self, face_encoding, criminal_data):
        best_match = None
        best_sim = 0.0
        
        q_vec = np.array(face_encoding)
        
        for criminal in criminal_data:
            known_encs = criminal.get("encodings", [])
            if not known_encs:
                continue
            
            for known_enc in known_encs:
                db_vec = np.array(known_enc)
                sim = float(np.dot(q_vec, db_vec))
                if sim > 0.70 and sim > best_sim:
                    best_sim = sim
                    best_match = criminal
        
        if best_match:
            print(f"[MATCH] {best_match.get('name', 'Unknown')} — similarity: {best_sim:.2f}")
        
        return best_match, best_sim
    
    def _handle_match(self, match, camera_id, frame, db, socketio, alert_service):
        from models.sighting import is_already_sighted_today, create_sighting
        from models.camera import get_camera_by_id
        
        if is_already_sighted_today(db, match["id"]):
            return
        
        _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
        snapshot = base64.b64encode(buffer).decode('utf-8')
        
        try:
            from bson import ObjectId
            camera = get_camera_by_id(db, camera_id)
            location = camera.get("location", "Unknown") if camera else "Unknown"
        except:
            location = "Unknown"
        
        sighting = create_sighting(db, match["id"], camera_id, snapshot, location)
        
        profile_photo = match.get("main_photo", "")
        
        alert_data = {
            "sighting_id":    str(sighting["_id"]),
            "criminal_id":    match["id"],
            "criminal_name":  match.get("name", "Unknown"),
            "criminal_crimes":match.get("crimes", []),
            "criminal_status":match.get("status", ""),
            "criminal_photo": profile_photo,
            "camera_id":      camera_id,
            "location":       location,
            "timestamp":      sighting["timestamp"].isoformat() + "Z",
            "snapshot":       snapshot,
            "is_missing_person": match.get("is_missing_person", False)
        }
        
        if alert_service:
            alert_service.send_alerts(alert_data, socketio, db)
    
    def generate_feed(self, camera_id, feed_url=0):
        try:
            source = int(feed_url)
        except (ValueError, TypeError):
            source = str(feed_url)
        
        cap = cv2.VideoCapture(source)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        
        camera_name = "Default Webcam"
        db = getattr(self, 'db', None)
        if db:
            try:
                from bson import ObjectId
                camera = db.cameras.find_one({"_id": ObjectId(camera_id)})
                if camera:
                    camera_name = camera.get("name", "Camera")
            except:
                pass

        try:
            if not cap.isOpened():
                while True:
                    frame_bytes = self._generate_fallback_frame(camera_id, camera_name, "CAMERA OFFLINE - SIMULATED")
                    yield (b'--frame\r\n'
                           b'Content-Type: image/jpeg\r\n\r\n' + frame_bytes + b'\r\n')
                    time.sleep(0.05)
            
            while True:
                ret, frame = cap.read()
                if not ret:
                    frame_bytes = self._generate_fallback_frame(camera_id, camera_name, "FEED INTERRUPTED")
                    yield (b'--frame\r\n'
                           b'Content-Type: image/jpeg\r\n\r\n' + frame_bytes + b'\r\n')
                    time.sleep(0.05)
                    continue
                
                _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                frame_bytes = buffer.tobytes()
                
                yield (b'--frame\r\n'
                       b'Content-Type: image/jpeg\r\n\r\n' + frame_bytes + b'\r\n')
        finally:
            cap.release()
    
    def generate_monitor_feed(self, camera_id):
        while self.monitoring.get(camera_id, False):
            with self._lock:
                frame_bytes = self.latest_frames.get(camera_id)
            
            if frame_bytes:
                yield (b'--frame\r\n'
                       b'Content-Type: image/jpeg\r\n\r\n' + frame_bytes + b'\r\n')
            
            time.sleep(0.03)

# Singleton
face_engine = FaceEngine()
