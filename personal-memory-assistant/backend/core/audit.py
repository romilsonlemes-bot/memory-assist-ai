from .models import AuditEvent


def record_audit(actor, action, target, outcome="success", details=None):
    AuditEvent.objects.create(
        actor=actor if getattr(actor, "is_authenticated", False) else None,
        action=action,
        target_type=target.__class__.__name__ if target is not None else "system",
        target_id=str(getattr(target, "pk", "")) if target is not None else "",
        outcome=outcome,
        details=details or {},
    )
