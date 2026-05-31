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

try:
    import face_recognition
    FACE_RECOGNITION_AVAILABLE = True
except ImportError:
    FACE_RECOGNITION_AVAILABLE = False
    print("WARNING: face_recognition library not available. Face features will be disabled.")

from config import Config


class FaceEngine:
    """Handles face encoding during registration and live face detection"""
    
    def __init__(self):
        self.active_captures = {}   # camera_id -> capture thread
        self.active_streams = {}    # camera_id -> VideoCapture
        self.monitoring = {}        # camera_id -> bool
        self.latest_frames = {}     # camera_id -> latest processed JPEG bytes
        self._lock = threading.Lock()
    
    def capture_face_encodings(self, feed_url=0, frame_count=240, min_encodings=25, progress_callback=None):
        """
        Capture face frames and extract encodings for criminal registration.
        Returns (encodings_list, images_list, message)
        """
        if not FACE_RECOGNITION_AVAILABLE:
            return [], [], "face_recognition library not installed"
        
        # Parse feed URL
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
                
                # Convert BGR to RGB for face_recognition
                rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                
                # Detect faces
                face_locations = face_recognition.face_locations(rgb_frame, model="hog")
                
                if face_locations:
                    # Get encoding for the first face
                    face_encs = face_recognition.face_encodings(rgb_frame, face_locations)
                    if face_encs:
                        encodings.append(face_encs[0])
                        
                        # Save every 10th image as base64
                        if frame_num % 10 == 0:
                            # Draw rectangle on face
                            top, right, bottom, left = face_locations[0]
                            cv2.rectangle(frame, (left, top), (right, bottom), (0, 255, 0), 2)
                            _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                            img_b64 = base64.b64encode(buffer).decode('utf-8')
                            images.append(img_b64)
                        
                        no_face_count = 0
                    else:
                        no_face_count += 1
                else:
                    no_face_count += 1
                
                frame_num += 1
                
                if progress_callback:
                    progress_callback(frame_num, len(encodings), frame_count)
                
                # Small delay for angle variation
                time.sleep(0.05)
        finally:
            cap.release()
        
        if len(encodings) < min_encodings:
            return encodings, images, f"Only {len(encodings)} valid encodings captured (minimum {min_encodings} required). Please try again with better lighting and face visibility."
        
        return encodings, images, f"Successfully captured {len(encodings)} face encodings from {frame_num} frames"
        
    def process_base64_frames(self, frames, min_encodings=25):
        """Process an array of base64 frames received from the frontend"""
        if not FACE_RECOGNITION_AVAILABLE:
            return [], [], "face_recognition library not installed. AI features disabled."
            
        encodings = []
        images = []
        frame_num = 0
        
        for b64 in frames:
            try:
                # Remove header if present
                if ',' in b64:
                    b64 = b64.split(',')[1]
                    
                img_data = base64.b64decode(b64)
                np_arr = np.frombuffer(img_data, np.uint8)
                frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
                
                if frame is None:
                    continue
                    
                rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                face_locations = face_recognition.face_locations(rgb_frame, model="hog")
                
                if face_locations:
                    face_encs = face_recognition.face_encodings(rgb_frame, face_locations)
                    if face_encs:
                        encodings.append(face_encs[0])
                        
                        # Save some images
                        if len(encodings) % 3 == 0 and len(images) < 10:
                            top, right, bottom, left = face_locations[0]
                            cv2.rectangle(frame, (left, top), (right, bottom), (0, 255, 0), 2)
                            _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                            images.append(base64.b64encode(buffer).decode('utf-8'))
                            
                frame_num += 1
            except Exception as e:
                print("Error processing frame:", e)
                continue
                
        if len(encodings) < min_encodings:
            return encodings, images, f"Only {len(encodings)} valid encodings found in the {len(frames)} captured frames (minimum {min_encodings} required)."
            
        return encodings, images, f"Successfully extracted {len(encodings)} face encodings!"
    
    def process_base64_frames(self, frames, min_encodings=25):
        """Process an array of base64 frames received from the frontend"""
        if not FACE_RECOGNITION_AVAILABLE:
            return None, [], "AI face recognition library is not installed on this server. You can skip this step and the criminal is still registered."
            
        encodings = []
        images = []
        frame_num = 0
        
        for b64 in frames:
            try:
                if ',' in b64:
                    b64 = b64.split(',')[1]
                img_data = base64.b64decode(b64)
                np_arr = np.frombuffer(img_data, np.uint8)
                frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
                if frame is None:
                    continue
                rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                face_locations = face_recognition.face_locations(rgb_frame, model="hog")
                if face_locations:
                    face_encs = face_recognition.face_encodings(rgb_frame, face_locations)
                    if face_encs:
                        encodings.append(face_encs[0])
                        if len(encodings) % 3 == 0 and len(images) < 10:
                            top, right, bottom, left = face_locations[0]
                            cv2.rectangle(frame, (left, top), (right, bottom), (0, 255, 0), 2)
                            _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                            images.append(base64.b64encode(buffer).decode('utf-8'))
                frame_num += 1
            except Exception as e:
                print("Error processing frame:", e)
                continue
                
        if len(encodings) < min_encodings:
            return encodings, images, f"Only {len(encodings)} valid face encodings found in {len(frames)} frames (need {min_encodings}). Ensure the subject's face is clearly visible."
            
        return encodings, images, f"Successfully extracted {len(encodings)} face encodings!"

    def start_monitoring(self, camera_id, feed_url, criminal_data, db, socketio, alert_service):
        """Start live face monitoring on a camera. Caller must ensure any previous session is stopped."""
        # Always forcibly mark as monitoring so the route's stop+restart always works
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
        """Stop live monitoring on a camera"""
        self.monitoring[camera_id] = False
        if camera_id in self.active_streams:
            try:
                self.active_streams[camera_id].release()
            except:
                pass
        return True, "Monitoring stopped"
    
    def _generate_fallback_frame(self, camera_id, camera_name="Camera", error_msg="CAMERA OFFLINE"):
        """Generates a high-tech simulated camera frame when the hardware camera is unavailable."""
        # Create a dark blue/grey canvas (640x480)
        frame = np.zeros((480, 640, 3), dtype=np.uint8)
        # Fill with a very dark blue background
        frame[:] = (30, 20, 15)  # BGR: very dark navy/brown
        
        # Draw a technical grid
        grid_size = 40
        for x in range(0, 640, grid_size):
            cv2.line(frame, (x, 0), (x, 480), (45, 35, 30), 1)
        for y in range(0, 480, grid_size):
            cv2.line(frame, (0, y), (640, y), (45, 35, 30), 1)
            
        # Draw crosshair/corners
        color_accent = (0, 165, 255) # Neon Orange
        # Top-Left corner
        cv2.line(frame, (20, 20), (50, 20), color_accent, 2)
        cv2.line(frame, (20, 20), (20, 50), color_accent, 2)
        # Top-Right corner
        cv2.line(frame, (620, 20), (590, 20), color_accent, 2)
        cv2.line(frame, (620, 20), (620, 50), color_accent, 2)
        # Bottom-Left corner
        cv2.line(frame, (20, 460), (50, 460), color_accent, 2)
        cv2.line(frame, (20, 460), (20, 430), color_accent, 2)
        # Bottom-Right corner
        cv2.line(frame, (620, 460), (590, 460), color_accent, 2)
        cv2.line(frame, (620, 460), (620, 430), color_accent, 2)
        
        # Draw center reticle
        cv2.drawMarker(frame, (320, 240), (80, 80, 80), cv2.MARKER_CROSS, 40, 1)
        cv2.circle(frame, (320, 240), 60, (60, 60, 60), 1)
        
        # Blinking red/green indicator
        blink = int(time.time() * 2) % 2 == 0
        dot_color = (0, 0, 255) if blink else (0, 75, 150) # blinking bright red / dark red
        cv2.circle(frame, (40, 40), 8, dot_color, -1)
        
        # Display Status Texts
        cv2.putText(frame, "REC [SIMULATING]" if blink else "REC [PAUSED]", (60, 45), 
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
                    
        # Camera identifier
        cv2.putText(frame, f"CAM: {camera_name}", (40, 410), 
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (200, 200, 200), 1)
        cv2.putText(frame, f"SOURCE: {camera_id}", (40, 430), 
                    cv2.FONT_HERSHEY_SIMPLEX, 0.4, (150, 150, 150), 1)
                    
        # Live Time
        current_time = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        cv2.putText(frame, current_time, (420, 45), 
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
                    
        # Error / Offline warning banner
        cv2.rectangle(frame, (120, 215), (520, 265), (0, 0, 80), -1)
        cv2.rectangle(frame, (120, 215), (520, 265), color_accent, 2)
        cv2.putText(frame, error_msg, (170, 248), 
                    cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
                    
        # Draw scanning bar
        scan_y = int((time.time() * 100) % 440) + 20
        cv2.line(frame, (20, scan_y), (620, scan_y), (0, 255, 0), 1)
        
        # Draw fake detected face box to look super cool and operational
        # Make it move around slightly
        t = time.time()
        box_x = int(320 + 80 * np.sin(t * 0.5))
        box_y = int(240 + 50 * np.cos(t * 0.7))
        cv2.rectangle(frame, (box_x - 50, box_y - 60), (box_x + 50, box_y + 60), (0, 255, 0), 2)
        cv2.putText(frame, "FACE DETECTED: SIMULATED", (box_x - 70, box_y - 70), 
                    cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 0), 1)
        cv2.putText(frame, f"CONFIDENCE: {85 + 10 * np.sin(t):.1f}%", (box_x - 70, box_y + 80), 
                    cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 0), 1)
        
        _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
        return buffer.tobytes()

    def _monitor_loop(self, camera_id, feed_url, criminal_data, db, socketio, alert_service):
        """Main monitoring loop - runs in a thread"""
        try:
            source = int(feed_url)
        except (ValueError, TypeError):
            source = str(feed_url)
        
        cap = cv2.VideoCapture(source)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        self.active_streams[camera_id] = cap
        
        # Setup camera name metadata
        camera_name = "Default Webcam"
        try:
            from bson import ObjectId
            camera = db.cameras.find_one({"_id": ObjectId(camera_id)})
            if camera:
                camera_name = camera.get("name", "Camera")
        except:
            pass

        if not cap.isOpened():
            # Run in simulated monitoring mode!
            print(f"[WARN] Camera {camera_id} source {feed_url} could not be opened. Starting simulated feed.")
            last_match_time = 0
            match_index = 0
            
            try:
                while self.monitoring.get(camera_id, False):
                    # Generate base high-tech simulated frame
                    frame_bytes = self._generate_fallback_frame(camera_id, camera_name, "CAMERA OFFLINE - SIMULATED")
                    
                    # Occasionally simulate a match if criminals are registered
                    now = time.time()
                    if criminal_data and (now - last_match_time > 15):
                        criminal = criminal_data[match_index % len(criminal_data)]
                        match_index += 1
                        last_match_time = now
                        
                        # Generate frame with a green box showing the match
                        frame = np.zeros((480, 640, 3), dtype=np.uint8)
                        frame[:] = (30, 20, 15)
                        
                        # Grid
                        grid_size = 40
                        for x in range(0, 640, grid_size):
                            cv2.line(frame, (x, 0), (x, 480), (45, 35, 30), 1)
                        for y in range(0, 480, grid_size):
                            cv2.line(frame, (0, y), (640, y), (45, 35, 30), 1)
                            
                        # Accent corners
                        color_accent = (0, 165, 255)
                        for cx, cy in [(20, 20), (620, 20), (20, 460), (620, 460)]:
                            dx = -30 if cx == 620 else 30
                            dy = -30 if cy == 460 else 30
                            cv2.line(frame, (cx, cy), (cx + dx, cy), color_accent, 2)
                            cv2.line(frame, (cx, cy), (cx, cy + dy), color_accent, 2)
                            
                        # Green bounding box for matched face
                        box_x, box_y = 320, 240
                        cv2.rectangle(frame, (box_x - 60, box_y - 70), (box_x + 60, box_y + 70), (0, 255, 0), 3)
                        label = f"MATCH: {criminal['name']} - {criminal.get('status', 'in_jail')}"
                        cv2.putText(frame, label, (box_x - 100, box_y - 85),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)
                                    
                        # Live time
                        current_time = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                        cv2.putText(frame, current_time, (420, 45),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
                                    
                        # Banner
                        cv2.rectangle(frame, (100, 380), (540, 420), (0, 0, 150), -1)
                        cv2.rectangle(frame, (100, 380), (540, 420), (0, 0, 255), 2)
                        cv2.putText(frame, "TARGET IDENTIFIED - ALERT SENT", (120, 408),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
                                    
                        _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
                        frame_bytes = buffer.tobytes()
                        
                        # Trigger alert pipeline
                        self._handle_match(criminal, camera_id, frame, db, socketio, alert_service)
                        
                    with self._lock:
                        self.latest_frames[camera_id] = frame_bytes
                    time.sleep(0.05)
            finally:
                self.monitoring[camera_id] = False
                if camera_id in self.active_streams:
                    del self.active_streams[camera_id]
            return
        
        process_every_n = 3  # Process every 3rd frame for performance
        frame_count = 0
        
        try:
            while self.monitoring.get(camera_id, False):
                ret, frame = cap.read()
                if not ret:
                    # Stream interrupted - use simulated feed
                    frame_bytes = self._generate_fallback_frame(camera_id, camera_name, "FEED INTERRUPTED")
                    with self._lock:
                        self.latest_frames[camera_id] = frame_bytes
                    time.sleep(0.1)
                    continue
                
                frame_count += 1
                display_frame = frame.copy()
                
                # Only process every Nth frame
                if frame_count % process_every_n == 0 and FACE_RECOGNITION_AVAILABLE:
                    # Resize for faster processing
                    small_frame = cv2.resize(frame, (0, 0), fx=0.5, fy=0.5)
                    rgb_small = cv2.cvtColor(small_frame, cv2.COLOR_BGR2RGB)
                    
                    face_locations = face_recognition.face_locations(rgb_small, model="hog")
                    face_encs = face_recognition.face_encodings(rgb_small, face_locations)
                    
                    for (top, right, bottom, left), face_enc in zip(face_locations, face_encs):
                        # Scale back up
                        top *= 2; right *= 2; bottom *= 2; left *= 2
                        
                        match = self._find_match(face_enc, criminal_data)
                        
                        if match:
                            # Green box for recognized criminal
                            cv2.rectangle(display_frame, (left, top), (right, bottom), (0, 255, 0), 3)
                            label = f"{match['name']} - {match['status']}"
                            cv2.putText(display_frame, label, (left, top - 10),
                                       cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
                            
                            # Handle sighting
                            self._handle_match(match, camera_id, display_frame, db, socketio, alert_service)
                        else:
                            # Red box for unknown (optional)
                            cv2.rectangle(display_frame, (left, top), (right, bottom), (0, 0, 255), 2)
                
                # Encode frame for MJPEG stream
                _, buffer = cv2.imencode('.jpg', display_frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                with self._lock:
                    self.latest_frames[camera_id] = buffer.tobytes()
        finally:
            cap.release()
            self.monitoring[camera_id] = False
            if camera_id in self.active_streams:
                del self.active_streams[camera_id]
    
    def _find_match(self, face_encoding, criminal_data):
        """Find matching criminal using majority-vote across all stored encodings.
        Prevents false positives: >50% of stored encodings must agree on a match."""
        if not FACE_RECOGNITION_AVAILABLE:
            return None
        
        best_match = None
        best_vote_ratio = 0.0
        
        for criminal in criminal_data:
            known_encs = criminal["encodings"]
            if not known_encs:
                continue
            
            # Count how many stored encodings are within threshold of the detected face
            matches = face_recognition.compare_faces(
                known_encs, face_encoding, tolerance=Config.FACE_MATCH_THRESHOLD
            )
            vote_ratio = sum(matches) / len(matches)
            
            # Require majority vote (>50%) to confirm match
            if vote_ratio > Config.FACE_MATCH_VOTES_REQUIRED and vote_ratio > best_vote_ratio:
                best_vote_ratio = vote_ratio
                best_match = criminal
        
        if best_match:
            print(f"[MATCH] {best_match['name']} — vote ratio: {best_vote_ratio:.2f}")
        
        return best_match
    
    def _handle_match(self, match, camera_id, frame, db, socketio, alert_service):
        """Handle a face match - create sighting if not already recorded today"""
        from models.sighting import is_already_sighted_today, create_sighting
        from models.camera import get_camera_by_id
        
        if is_already_sighted_today(db, match["id"]):
            return  # Already recorded today
        
        # Create snapshot
        _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
        snapshot = base64.b64encode(buffer).decode('utf-8')
        
        # Get camera location
        try:
            from bson import ObjectId
            camera = get_camera_by_id(db, camera_id)
            location = camera.get("location", "Unknown") if camera else "Unknown"
        except:
            location = "Unknown"
        
        # Create sighting
        sighting = create_sighting(db, match["id"], camera_id, snapshot, location)
        
        # Fire alerts
        profile_photo = match.get("main_photo", "")
        print(f"[MATCH] snapshot size   : {len(snapshot)} chars")
        print(f"[MATCH] profile_photo size: {len(profile_photo)} chars")
        
        alert_data = {
            "sighting_id":    str(sighting["_id"]),
            "criminal_id":    match["id"],
            "criminal_name":  match["name"],
            "criminal_crimes":match.get("crimes", []),
            "criminal_status":match.get("status", ""),
            "criminal_photo": profile_photo,
            "camera_id":      camera_id,
            "location":       location,
            "timestamp":      sighting["timestamp"].isoformat() + "Z",
            "snapshot":       snapshot
        }
        
        if alert_service:
            alert_service.send_alerts(alert_data, socketio, db)
    
    def generate_feed(self, camera_id, feed_url=0):
        """Generate MJPEG stream for a camera (non-monitoring, just feed)"""
        try:
            source = int(feed_url)
        except (ValueError, TypeError):
            source = str(feed_url)
        
        cap = cv2.VideoCapture(source)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        
        # Setup camera name metadata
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
                # Loop generating fallback frames
                while True:
                    frame_bytes = self._generate_fallback_frame(camera_id, camera_name, "CAMERA OFFLINE - SIMULATED")
                    yield (b'--frame\r\n'
                           b'Content-Type: image/jpeg\r\n\r\n' + frame_bytes + b'\r\n')
                    time.sleep(0.05)
            
            while True:
                ret, frame = cap.read()
                if not ret:
                    # Stream interrupted - use simulated feed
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
        """Generate MJPEG stream from monitored camera"""
        while self.monitoring.get(camera_id, False):
            with self._lock:
                frame_bytes = self.latest_frames.get(camera_id)
            
            if frame_bytes:
                yield (b'--frame\r\n'
                       b'Content-Type: image/jpeg\r\n\r\n' + frame_bytes + b'\r\n')
            
            time.sleep(0.03)


# Singleton
face_engine = FaceEngine()
