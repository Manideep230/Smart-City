"""
Alert Service — Email + Socket.IO Dashboard Alerts
Images sent as file attachments (most reliable across all email clients including Gmail)
"""
import smtplib
import base64
import math
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from email.mime.image import MIMEImage
import jwt
from datetime import datetime, timedelta
from config import Config

def haversine(lat1, lon1, lat2, lon2):
    """Calculate distance between two points in km"""
    if lat1 is None or lon1 is None or lat2 is None or lon2 is None:
        return float('inf')
    R = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2)**2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return R * c


class AlertService:
    """Handles sending alerts via email and Socket.IO"""

    def send_alerts(self, alert_data, socketio, db):
        """Send all alert types"""
        self.send_dashboard_alert(alert_data, socketio)
        
        # Proximity Logic
        camera_lat = alert_data.get("lat", 0.0)
        camera_lng = alert_data.get("lng", 0.0)
        
        from models.settings import get_settings
        settings = get_settings(db)
        radius = settings.get("alert_radius_km", 5.0)
        
        recent_threshold = datetime.utcnow() - timedelta(minutes=5)
        officers_cursor = db.users.find({
            "role": "policeman",
            "is_online": True,
            "last_location_update": {"$gte": recent_threshold}
        })
        
        officers_notified = 0
        email_sent = False
        
        for officer in officers_cursor:
            dist = haversine(camera_lat, camera_lng, officer.get("lat"), officer.get("lng"))
            if dist <= radius:
                # Generate deep link token
                token = jwt.encode({
                    "sighting_id": alert_data.get("sighting_id"),
                    "officer_id": str(officer["_id"]),
                    "exp": datetime.utcnow() + timedelta(hours=2)
                }, Config.JWT_SECRET_KEY, algorithm="HS256")
                
                deep_link = f"{Config.CORS_ORIGINS[0]}/officer/navigation/{token}"
                dist_str = f"{dist:.1f}"
                
                if self.send_email_alert(alert_data, officer["email"], dist_str, deep_link):
                    officers_notified += 1
                    email_sent = True
                    
        # Fallback to Admin if no officers nearby
        if officers_notified == 0:
            email_sent = self.send_email_alert(alert_data, Config.ADMIN_EMAIL, distance_str=None, deep_link=None)

        # Update sighting record with alert status
        if alert_data.get("sighting_id"):
            try:
                from bson import ObjectId
                db.sightings.update_one(
                    {"_id": ObjectId(alert_data["sighting_id"])},
                    {"$set": {"alert_sent": {"dashboard": True, "email": email_sent}}}
                )
            except Exception as e:
                print(f"[ALERT] Error updating sighting alert status: {e}")

    def send_dashboard_alert(self, alert_data, socketio):
        """Emit Socket.IO event for dashboard alert"""
        try:
            socketio.emit('new_sighting', {
                "sighting_id":    alert_data.get("sighting_id", ""),
                "criminal_id":    alert_data.get("criminal_id", ""),
                "criminal_name":  alert_data.get("criminal_name", "Unknown"),
                "criminal_crimes":alert_data.get("criminal_crimes", []),
                "criminal_status":alert_data.get("criminal_status", ""),
                "criminal_photo": alert_data.get("criminal_photo", ""),
                "camera_id":      alert_data.get("camera_id", ""),
                "location":       alert_data.get("location", "Unknown"),
                "lat":            alert_data.get("lat", 0.0),
                "lng":            alert_data.get("lng", 0.0),
                "timestamp":      alert_data.get("timestamp", ""),
                "snapshot":       alert_data.get("snapshot", "")
            })
            print(f"[ALERT] Dashboard alert sent for: {alert_data.get('criminal_name')}")
        except Exception as e:
            print(f"[ALERT] Error sending dashboard alert: {e}")

    def send_email_alert(self, alert_data, recipient_email, distance_str=None, deep_link=None):
        """Send email alert — HTML body + images as attachments (Gmail-safe)"""
        try:
            if (Config.SMTP_USERNAME in ("your-email@gmail.com", "your-gmail@gmail.com")
                    or Config.SMTP_PASSWORD in ("your-app-password", "xxxx xxxx xxxx xxxx")):
                print("[EMAIL] Alert skipped — SMTP credentials not configured in config.py")
                return False

            criminal_name = alert_data.get('criminal_name', 'Unknown')
            crimes        = ', '.join(alert_data.get('criminal_crimes', [])) or 'N/A'
            status        = alert_data.get('criminal_status', 'N/A').upper()
            location      = alert_data.get('location', 'Unknown')
            
            # Format UTC ISO string to IST for Email
            timestamp_raw = alert_data.get('timestamp', 'N/A')
            timestamp = timestamp_raw
            if timestamp_raw and timestamp_raw != 'N/A':
                try:
                    from datetime import datetime, timedelta
                    parse_str = timestamp_raw
                    if parse_str.endswith('Z'):
                        parse_str = parse_str[:-1]
                    dt = datetime.fromisoformat(parse_str)
                    ist_dt = dt + timedelta(hours=5, minutes=30)
                    timestamp = ist_dt.strftime("%d-%b-%Y %I:%M:%S %p IST")
                except Exception as ex:
                    print(f"[EMAIL] Error formatting timestamp: {ex}")
            
            snapshot_b64  = alert_data.get('snapshot', '')
            profile_b64   = alert_data.get('criminal_photo', '')

            print(f"[EMAIL] snapshot_b64 length : {len(snapshot_b64)}")
            print(f"[EMAIL] profile_b64 length  : {len(profile_b64)}")

            # ── Root mixed container ───────────────────────────────────────────
            msg = MIMEMultipart('mixed')
            msg['From']    = Config.SMTP_USERNAME
            msg['To']      = recipient_email
            
            is_missing = alert_data.get('is_missing_person', False)
            subject_prefix = f"🚨 {'Missing Person' if is_missing else 'Criminal'} Sighted Near You ({distance_str} km) — " if distance_str else f"🚨 CriminalWatch Alert: {'Missing Person' if is_missing else 'Criminal'} "
            msg['Subject'] = f"{subject_prefix}{criminal_name} Sighted!"

            # Build attachment note lines for the HTML body
            attachment_note = ""
            if snapshot_b64 or profile_b64:
                attachment_note = """
                <p style="color:#aaa; font-size:13px; margin-top:16px;">
                  📎 Images are attached to this email — see attachments below.
                </p>"""

            # ── HTML body ─────────────────────────────────────────────────────
            html = f"""
            <html>
            <body style="font-family:Arial,sans-serif; background:#0a0e27;
                         color:#fff; padding:20px; margin:0;">
              <div style="max-width:600px; margin:0 auto; background:#1a1e3e;
                          border-radius:12px; padding:30px;
                          border:1px solid #00d4ff33;">

                <h1 style="color:#ff3366; margin-top:0; font-size:22px;">
                  🚨 {'Missing Person' if is_missing else 'Criminal'} Sighting Alert
                </h1>
                <hr style="border:none; border-top:1px solid #00d4ff33; margin:16px 0;">

                <table style="width:100%; border-collapse:collapse;
                              color:#ccc; font-size:14px;">
                  <tr>
                    <td style="padding:10px 0; color:#00d4ff; font-weight:600; width:120px;">
                      Name:
                    </td>
                    <td style="padding:10px 0; color:#fff; font-weight:700; font-size:17px;">
                      {criminal_name}
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; color:#00d4ff; font-weight:600;">Crimes:</td>
                    <td style="padding:10px 0;">{crimes}</td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; color:#00d4ff; font-weight:600;">Status:</td>
                    <td style="padding:10px 0;">
                      <span style="background:#ff336622; color:#ff3366;
                                   padding:3px 12px; border-radius:12px;
                                   font-size:12px; font-weight:700; letter-spacing:1px;">
                        {status}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; color:#00d4ff; font-weight:600;">Location:</td>
                    <td style="padding:10px 0;">{location}</td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; color:#00d4ff; font-weight:600;">Time:</td>
                    <td style="padding:10px 0;">{timestamp}</td>
                  </tr>
                  {f'''
                  <tr>
                    <td style="padding:10px 0; color:#ffcc00; font-weight:600;">Distance:</td>
                    <td style="padding:10px 0; color:#ffcc00;">{distance_str} km from your current location</td>
                  </tr>
                  ''' if distance_str else ''}
                </table>

                {attachment_note}

                {f'''
                <div style="margin-top: 25px; text-align: center;">
                    <a href="{deep_link}" style="display: inline-block; background-color: #ff3366; color: #ffffff; padding: 14px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px; letter-spacing: 0.5px;">
                        🧭 Open Live Navigation
                    </a>
                </div>
                ''' if deep_link else ''}

                <hr style="border:none; border-top:1px solid #00d4ff33; margin:20px 0 10px;">
                <p style="color:#444; font-size:11px; margin:0;">
                  Automated alert — CriminalWatch Surveillance System
                </p>
              </div>
            </body>
            </html>
            """

            msg.attach(MIMEText(html, 'html'))

            # ── Attach snapshot as a real file attachment ─────────────────────
            if snapshot_b64:
                try:
                    raw = base64.b64decode(snapshot_b64)
                    img = MIMEImage(raw, _subtype='jpeg')
                    img.add_header(
                        'Content-Disposition', 'attachment',
                        filename=f'snapshot_{criminal_name.replace(" ", "_")}.jpg'
                    )
                    msg.attach(img)
                    print("[EMAIL] Snapshot image attached successfully")
                except Exception as e:
                    print(f"[EMAIL] Failed to attach snapshot: {e}")

            # ── Attach profile photo as a real file attachment ────────────────
            if profile_b64:
                try:
                    raw = base64.b64decode(profile_b64)
                    img = MIMEImage(raw, _subtype='jpeg')
                    img.add_header(
                        'Content-Disposition', 'attachment',
                        filename=f'profile_{criminal_name.replace(" ", "_")}.jpg'
                    )
                    msg.attach(img)
                    print("[EMAIL] Profile photo attached successfully")
                except Exception as e:
                    print(f"[EMAIL] Failed to attach profile photo: {e}")

            # ── Send ──────────────────────────────────────────────────────────
            server = smtplib.SMTP(Config.SMTP_HOST, Config.SMTP_PORT)
            server.starttls()
            server.login(Config.SMTP_USERNAME, Config.SMTP_PASSWORD)
            server.sendmail(Config.SMTP_USERNAME, recipient_email, msg.as_string())
            server.quit()

            print(f"[EMAIL] ✅ Alert email sent to {recipient_email} for: {criminal_name}")
            return True

        except Exception as e:
            print(f"[EMAIL] ❌ Error sending email alert: {e}")
            return False


# Singleton
alert_service = AlertService()
