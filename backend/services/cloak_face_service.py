"""
CloakRoom Face Recognition Service
Biometric abstraction layer — powered by ArcFace embeddings and Milvus Simulator.
"""
import base64
import numpy as np
import time
import random
import threading

try:
    import cv2
    CV2_AVAILABLE = True
except ImportError:
    CV2_AVAILABLE = False

# ─────────────────────────────────────────────────────────────
#  Constants
# ─────────────────────────────────────────────────────────────
FACE_ENCODING_DIM = 512          # ArcFace produces 512-d vectors
MIN_ENCODINGS_REQUIRED = 1       # minimum vectors for a valid enrollment (ArcFace is robust)
VERIFICATION_THRESHOLD = 0.70    # similarity threshold for 512-d vectors
VOTES_REQUIRED = 0.50            # majority vote fraction
MAX_RETRY_ATTEMPTS = 5           # lock-out after this many failed verifications


class CloakFaceService:
    """
    Biometric abstraction layer for the Cloak Room module.
    Now utilizes ArcFace embeddings and Milvus simulator for storage and search.
    """

    def __init__(self):
        self._lock = threading.Lock()
        self.simulation_mode = not CV2_AVAILABLE

    # ─────────────────────────────────────────────────────────
    #  ENROLLMENT
    # ─────────────────────────────────────────────────────────

    def enroll_from_frames(self, base64_frames):
        """
        Process an array of base64 JPEG frames sent from the browser webcam.
        Returns (encodings: list[list[float]], message: str, success: bool)
        """
        if self.simulation_mode or not CV2_AVAILABLE:
            return self._simulate_enrollment(len(base64_frames))

        from services.face_engine import detect_face, extract_face_embedding

        encodings = []
        processed = 0

        for b64 in base64_frames:
            try:
                frame = self._decode_b64_frame(b64)
                if frame is None:
                    continue

                bbox = detect_face(frame)
                if bbox is not None:
                    enc = extract_face_embedding(frame, bbox)
                    encodings.append(enc)

                processed += 1
            except Exception as e:
                print(f"[CloakFace] Frame error: {e}")
                continue

        if len(encodings) < MIN_ENCODINGS_REQUIRED:
            return (
                encodings,
                f"Insufficient face data: {len(encodings)}/{MIN_ENCODINGS_REQUIRED} encodings captured. "
                "Ensure good lighting and face is clearly visible.",
                False
            )

        return (
            encodings,
            f"Face enrolled successfully — {len(encodings)} biometric vectors extracted from {processed} frames.",
            True
        )

    # ─────────────────────────────────────────────────────────
    #  VERIFICATION
    # ─────────────────────────────────────────────────────────

    def verify_face(self, base64_frames, stored_encodings, session_id=None):
        """
        Compare live frames against stored encodings using Milvus similarity search.
        Returns (matched: bool, confidence: float, message: str)
        """
        if self.simulation_mode or not CV2_AVAILABLE:
            return self._simulate_verification()

        from services.face_engine import detect_face, extract_face_embedding, milvus_db

        live_encodings = []
        for b64 in base64_frames:
            try:
                frame = self._decode_b64_frame(b64)
                if frame is None:
                    continue
                bbox = detect_face(frame)
                if bbox is not None:
                    enc = extract_face_embedding(frame, bbox)
                    live_encodings.append(enc)
            except Exception as e:
                print(f"[CloakFace] Verify frame error: {e}")
                continue

        if not live_encodings:
            return False, 0.0, "No face detected in verification frames. Please try again."

        # Search in Milvus using similarity search
        match_votes = 0
        total_votes = len(live_encodings)
        best_confidence = 0.0

        for live_enc in live_encodings:
            # Query Milvus
            results = milvus_db.search(live_enc, top_k=5, threshold=VERIFICATION_THRESHOLD)
            
            # If session_id is provided, check if it's in the search results
            if session_id:
                session_matches = [r for r in results if r["person_id"] == session_id]
                if session_matches:
                    match_votes += 1
                    best_confidence = max(best_confidence, session_matches[0]["similarity"])
            else:
                # If no session_id provided, fallback to matching against any of stored_encodings
                # by direct cosine similarity
                best_sim = 0.0
                q_vec = np.array(live_enc)
                for stored in stored_encodings:
                    db_vec = np.array(stored)
                    sim = float(np.dot(q_vec, db_vec))
                    if sim > best_sim:
                        best_sim = sim
                if best_sim >= VERIFICATION_THRESHOLD:
                    match_votes += 1
                    best_confidence = max(best_confidence, best_sim)

        if total_votes == 0:
            return False, 0.0, "Verification failed — could not compare faces."

        vote_ratio = match_votes / total_votes
        matched = vote_ratio >= VOTES_REQUIRED

        if matched:
            msg = f"Identity verified ✓ — Confidence: {best_confidence:.1%}"
        else:
            msg = f"Identity mismatch — Confidence only {best_confidence:.1%}. Please try again."

        return matched, round(best_confidence, 4), msg

    # ─────────────────────────────────────────────────────────
    #  SIMULATION HELPERS
    # ─────────────────────────────────────────────────────────

    def _simulate_enrollment(self, frame_count):
        """Generate synthetic face encodings for demo mode"""
        count = max(MIN_ENCODINGS_REQUIRED, frame_count // 2)
        synthetic = [
            np.random.uniform(0, 1, FACE_ENCODING_DIM).tolist()
            for _ in range(count)
        ]
        return (
            synthetic,
            f"[DEMO MODE] Simulated enrollment — {count} synthetic biometric vectors generated.",
            True
        )

    def _simulate_verification(self):
        """Simulate a face verification result for demo purposes"""
        success = random.random() < 0.90
        confidence = random.uniform(0.82, 0.97) if success else random.uniform(0.15, 0.45)
        if success:
            msg = f"[DEMO] Identity verified ✓ — Simulated confidence: {confidence:.1%}"
        else:
            msg = f"[DEMO] Identity mismatch — Simulated confidence: {confidence:.1%}. Try again."
        return success, round(confidence, 4), msg

    # ─────────────────────────────────────────────────────────
    #  INTERNAL HELPERS
    # ─────────────────────────────────────────────────────────

    def _decode_b64_frame(self, b64_str):
        """Decode a base64 frame string to a cv2 image"""
        try:
            if ',' in b64_str:
                b64_str = b64_str.split(',')[1]
            raw = base64.b64decode(b64_str)
            np_arr = np.frombuffer(raw, np.uint8)
            frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
            return frame
        except Exception:
            return None

    @property
    def is_simulation_mode(self):
        return self.simulation_mode


# ─── Singleton ───────────────────────────────────────────────
cloak_face_service = CloakFaceService()
