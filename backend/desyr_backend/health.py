from django.http import JsonResponse
from django.views.decorators.http import require_GET


@require_GET
def health(request):
    # Liveness only: avoid waking a serverless database for every health probe.
    return JsonResponse({'status':'ok'})
