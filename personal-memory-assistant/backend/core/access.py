from .models import User


def accessible_assisted_user_ids(user):
    if user.is_superuser:
        return list(User.objects.filter(role=User.Role.ASSISTED).values_list("id", flat=True))
    if user.role == User.Role.ASSISTED:
        return [user.id]
    return list(user.assisted_users.filter(role=User.Role.ASSISTED).values_list("id", flat=True))


def can_access_assisted_user(user, assisted_user_id):
    return assisted_user_id in accessible_assisted_user_ids(user)
