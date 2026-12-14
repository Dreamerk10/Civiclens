"""Non-blocking real-time email notifications using Python's built-in smtplib."""
from __future__ import annotations

import html
import logging
import smtplib
from datetime import datetime
from email.message import EmailMessage
from threading import Thread

from ..config import get_settings

log = logging.getLogger("civiclens.notifications")


def _maps_url(lat: float | None, lon: float | None) -> str | None:
    if lat is None or lon is None:
        return None
    return f"https://www.google.com/maps?q={lat},{lon}"


def _format_due(due_at: datetime | None) -> str:
    if due_at is None:
        return "N/A"
    return due_at.strftime("%Y-%m-%d %H:%M UTC")


def _build_message(to_email: str, subject: str, lines: list[tuple[str, str]], summary: str) -> EmailMessage:
    s = get_settings()
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = s.smtp_from
    msg["To"] = to_email

    plain_rows = "\n".join(f"- {k}: {v}" for k, v in lines if v)
    msg.set_content(f"{summary}\n\n{plain_rows}\n\n— CivicLens")

    html_rows = "".join(
        f"<tr><td style='padding:6px 12px 6px 0;color:#64748b;font-weight:600'>{html.escape(k)}</td>"
        f"<td style='padding:6px 0;color:#0f172a'>{html.escape(v)}</td></tr>"
        for k, v in lines
        if v
    )
    msg.add_alternative(
        f"""<div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:16px">
  <p style="margin:0 0 12px;font-size:15px;color:#0f172a">{html.escape(summary)}</p>
  <table style="border-collapse:collapse;width:100%;font-size:14px">{html_rows}</table>
  <p style="margin:16px 0 0;font-size:12px;color:#94a3b8">Automated real-time alert from CivicLens</p>
</div>""",
        subtype="html",
    )
    return msg


def _send_sync(msg: EmailMessage) -> None:
    s = get_settings()
    if not s.smtp_host or not msg["To"]:
        return
    try:
        if s.smtp_use_ssl:
            with smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, timeout=10) as server:
                if s.smtp_user and s.smtp_password:
                    server.login(s.smtp_user, s.smtp_password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=10) as server:
                if s.smtp_tls:
                    server.starttls()
                if s.smtp_user and s.smtp_password:
                    server.login(s.smtp_user, s.smtp_password)
                server.send_message(msg)
        log.info("Email sent to %s: %s", msg["To"], msg["Subject"])
    except Exception:  # noqa: BLE001 — never fail an API request because of email
        log.exception("Failed to send email to %s", msg["To"])


def send_email_async(to_email: str, subject: str, lines: list[tuple[str, str]], summary: str) -> None:
    """Dispatch an email in a daemon thread so API responses stay instant."""
    s = get_settings()
    if not s.smtp_host or not to_email:
        return
    msg = _build_message(to_email, subject, lines, summary)
    Thread(target=_send_sync, args=(msg,), daemon=True).start()


def notify_report_created(
    *,
    reporter_email: str,
    dept_email: str,
    reference: str,
    title: str,
    dept_name: str,
    priority: str,
    address: str,
    latitude: float | None,
    longitude: float | None,
    due_at: datetime | None,
) -> None:
    location = address or (_maps_url(latitude, longitude) or "Not provided")
    details = [
        ("Reference", reference),
        ("Issue", title),
        ("Priority", priority.upper()),
        ("Department", dept_name),
        ("Location", location),
        ("SLA Due", _format_due(due_at)),
    ]
    send_email_async(
        reporter_email,
        f"[CivicLens] Report {reference} submitted",
        details,
        f"Your civic report ({reference}) has been submitted and routed to {dept_name}.",
    )
    if dept_email:
        send_email_async(
            dept_email,
            f"[CivicLens] New {priority.upper()} report {reference}: {title}",
            details,
            f"A new report ({reference}) has been assigned to {dept_name}.",
        )


def notify_status_changed(
    *,
    reporter_email: str,
    reference: str,
    title: str,
    status_label: str,
    actor: str,
    note: str = "",
) -> None:
    details = [
        ("Reference", reference),
        ("Issue", title),
        ("New Status", status_label),
        ("Updated By", actor),
        ("Note", note),
    ]
    send_email_async(
        reporter_email,
        f"[CivicLens] {reference} is now {status_label}",
        details,
        f"Your report {reference} ({title}) has been updated to {status_label}.",
    )


def notify_reassigned(
    *,
    reporter_email: str,
    dept_email: str,
    reference: str,
    title: str,
    dept_name: str,
    actor: str,
    due_at: datetime | None,
) -> None:
    details = [
        ("Reference", reference),
        ("Issue", title),
        ("New Department", dept_name),
        ("Re-routed By", actor),
        ("SLA Due", _format_due(due_at)),
    ]
    send_email_async(
        reporter_email,
        f"[CivicLens] {reference} re-routed to {dept_name}",
        details,
        f"Your report {reference} has been re-routed to {dept_name} as {title}.",
    )
    if dept_email:
        send_email_async(
            dept_email,
            f"[CivicLens] Re-routed report {reference}: {title}",
            details,
            f"Report {reference} has been re-routed to {dept_name}.",
        )


def notify_escalated(
    *,
    reporter_email: str,
    dept_email: str,
    reference: str,
    title: str,
    level_title: str,
    reason: str,
    due_at: datetime | None,
) -> None:
    details = [
        ("Reference", reference),
        ("Issue", title),
        ("Escalation Level", level_title),
        ("Reason", reason),
        ("New SLA Due", _format_due(due_at)),
    ]
    send_email_async(
        reporter_email,
        f"[CivicLens] {reference} escalated to {level_title}",
        details,
        f"Report {reference} ({title}) has been escalated to {level_title}.",
    )
    if dept_email:
        send_email_async(
            dept_email,
            f"[CivicLens] Escalation alert: {reference} → {level_title}",
            details,
            f"Report {reference} requires attention at the {level_title} level.",
        )


def build_authority_concern_email(
    *,
    to_email: str,
    to_name: str,
    from_name: str,
    from_email: str,
    reference: str,
    title: str,
    description: str,
    priority: str,
    status_label: str,
    escalation_title: str,
    address: str,
    latitude: float | None,
    longitude: float | None,
    note: str = "",
) -> tuple[str, str, str, bool]:
    """Compose & optionally SMTP-dispatch a one-click authority email with full concern & location."""
    from urllib.parse import quote

    maps = _maps_url(latitude, longitude)
    coords_str = f"{latitude:.5f}, {longitude:.5f}" if (latitude is not None and longitude is not None) else ""
    location_parts = [p for p in [address, coords_str, maps] if p]
    location_text = " | ".join(location_parts) if location_parts else "Not provided"

    subject = f"[CivicLens] Action Required: {reference} — {title}"
    details = [
        ("Reference", reference),
        ("Issue / Concern", title),
        ("Details", description or "No additional description provided"),
        ("Priority", priority.upper()),
        ("Current Status", status_label),
        ("Escalation Level", escalation_title),
        ("Location", location_text),
        ("Reported / Sent By", f"{from_name} ({from_email})"),
        ("Additional Note", note),
    ]
    plain_lines = "\n".join(f"- {k}: {v}" for k, v in details if v)
    body = (
        f"Dear {to_name},\n\n"
        f"Please review and take action on the following civic issue reported via CivicLens:\n\n"
        f"{plain_lines}\n\n"
        f"Regards,\n{from_name} ({from_email})"
    )
    mailto_url = f"mailto:{quote(to_email)}?subject={quote(subject)}&body={quote(body)}"

    s = get_settings()
    sent_via_smtp = bool(s.smtp_host and to_email)
    if sent_via_smtp:
        msg = _build_message(
            to_email,
            subject,
            details,
            f"{from_name} ({from_email}) is requesting action from {to_name} on report {reference}.",
        )
        msg["Reply-To"] = from_email
        Thread(target=_send_sync, args=(msg,), daemon=True).start()

    return subject, body, mailto_url, sent_via_smtp
