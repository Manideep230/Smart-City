"""
CloakRoom Face Recognition Service
Biometric abstraction layer — supports real face_recognition and demo simulation mode.
Designed to be hardware-agnostic and model-replaceable.
"""
import base64
import numpy as np
import time
import random
import threading

try:
    import face_recognition as _fr
    FACE_RECOGNITION_AVAILABLE = True
except ImportError:
    FACE_RECOGNITION_AVAILABLE = False
    print("[CloakRoom] face_recognition not available — running in SIMULATION mode")

try:
    import cv2
    CV2_AVAILABLE = True
except ImportError:
    CV2_AVAILABLE = False


# ─────────────────────────────────────────────────────────────
#  Constants
# ─────────────────────────────────────────────────────────────
FACE_ENCODING_DIM = 128          # face_recognition produces 128-d vectors
MIN_ENCODINGS_REQUIRED = 15      # minimum vectors for a valid enrollment
VERIFICATION_THRESHOLD = 0.48    # lower = stricter
VOTES_REQUIRED = 0.50            # majority vote fraction
MAX_RETRY_ATTEMPTS = 5           # lock-out after this many failed verifications


class CloakFaceService:
    """
    Biometric abstraction layer for the Cloak Room module.

    Responsibilities:
    - Customer face enrollment (capture + encode)
    - Face verification against stored encodings
    - Confidence scoring
    - Simulation fallback when real hardware unavailable

    Architecture note:
        This service is intentionally decoupled from the FaceEngine used by the
        criminal surveillance module.  Different threat models, different retention
        policies, different confidence thresholds.

    Future hardware integration points:
        - swap _encode_frame() to call an edge AI accelerator
        - swap _capture_from_webcam() to call hardware SDK
        - plug in Raspberry Pi / ESP32 camera via RTSP / HTTP stream
    """

    def __init__(self):
        self._lock = threading.Lock()
        self.simulation_mode = not FACE_RECOGNITION_AVAILABLE

    # ─────────────────────────────────────────────────────────
    #  ENROLLMENT
    # ─────────────────────────────────────────────────────────

    def enroll_from_frames(self, base64_frames):
        """
        Process an array of base64 JPEG frames sent from the browser webcam.
        Returns (encodings: list[np.array], message: str, success: bool)
        """
        if self.simulation_mode:
            return self._simulate_enrollment(len(base64_frames))

        if not CV2_AVAILABLE:
            return self._simulate_enrollment(len(base64_frames))

        encodings = []
        processed = 0

        for b64 in base64_frames:
            try:
                frame = self._decode_b64_frame(b64)
                if frame is None:
                    continue

                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                locations = _fr.face_locations(rgb, model="hog")

                if locations:
                    encs = _fr.face_encodings(rgb, locations)
                    if encs:
                        encodings.append(encs[0])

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

    def verify_face(self, base64_frames, stored_encodings):
        """
        Compare live frames against stored encodings.
        Returns (matched: bool, confidence: float, message: str)

        confidence range: 0.0–1.0  (1.0 = perfect match)
        """
        if self.simulation_mode or not CV2_AVAILABLE:
            return self._simulate_verification()

        if not stored_encodings:
            return False, 0.0, "No enrolled face data found for this session."

        live_encodings = []
        for b64 in base64_frames:
            try:
                frame = self._decode_b64_frame(b64)
                if frame is None:
                    continue
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                locations = _fr.face_locations(rgb, model="hog")
                if locations:
                    encs = _fr.face_encodings(rgb, locations)
                    if encs:
                        live_encodings.append(encs[0])
            except Exception as e:
                print(f"[CloakFace] Verify frame error: {e}")
                continue

        if not live_encodings:
            return False, 0.0, "No face detected in verification frames. Please try again."

        # Majority-vote across all live × stored encoding pairs
        total_votes = 0
        match_votes = 0
        distance_sum = 0.0
        comparison_count = 0

        for live_enc in live_encodings:
            distances = _fr.face_distance(stored_encodings, live_enc)
            for dist in distances:
                total_votes += 1
                comparison_count += 1
                distance_sum += float(dist)
                if dist < VERIFICATION_THRESHOLD:
                    match_votes += 1

        if total_votes == 0:
            return False, 0.0, "Verification failed — could not compare faces."

        vote_ratio = match_votes / total_votes
        avg_distance = distance_sum / comparison_count
        confidence = max(0.0, min(1.0, 1.0 - avg_distance))

        matched = vote_ratio >= VOTES_REQUIRED

        if matched:
            msg = f"Identity verified ✓ — Confidence: {confidence:.1%}"
        else:
            msg = f"Identity mismatch — Confidence only {confidence:.1%}. Please try again."

        return matched, round(confidence, 4), msg

    # ─────────────────────────────────────────────────────────
    #  SIMULATION HELPERS
    # ─────────────────────────────────────────────────────────

    def _simulate_enrollment(self, frame_count):
        """Generate synthetic face encodings for demo mode"""
        count = max(MIN_ENCODINGS_REQUIRED, frame_count // 2)
        synthetic = [
            np.random.uniform(0, 1, FACE_ENCODING_DIM).astype(np.float64)
            for _ in range(count)
        ]
        return (
            synthetic,
            f"[DEMO MODE] Simulated enrollment — {count} synthetic biometric vectors generated.",
            True
        )

    def _simulate_verification(self):
        """Simulate a face verification result for demo purposes"""
        # 90% success rate in demo mode for realism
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
