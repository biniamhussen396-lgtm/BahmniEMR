import requests
import urllib3
urllib3.disable_warnings()

s = requests.Session()
urls = [
    ('orders index.html', 'https://192.168.10.5/bahmni/orders/index.html', '20261122a'),
    ('orderFulfillmentController.js', 'https://192.168.10.5/bahmni/orders/controllers/orderFulfillmentController.js?v=20261122a', '$q.all(['),
    ('conceptSet.js', 'https://192.168.10.5/bahmni/common/concept-set/directives/conceptSet.js?v=20261122a', '$watchGroup'),
    ('conceptSet.html', 'https://192.168.10.5/bahmni/common/concept-set/views/conceptSet.html', 'rootObservation && !rootObservation.hidden'),
    ('orderFulfillment.html', 'https://192.168.10.5/bahmni/orders/views/orderFulfillment.html', 'order.attachedFormName || formName')
]

all_passed = True
for name, url, token in urls:
    r = s.get(url, verify=False, timeout=10)
    has_token = token in r.text
    print(f'{name}: status {r.status_code}, length {len(r.text)}, contains "{token}": {has_token}')
    if r.status_code != 200 or not has_token:
        all_passed = False

if all_passed:
    print('ALL DEPLOYED ASSETS VERIFIED ON LIVE SERVER 192.168.10.5!')
else:
    print('VERIFICATION FAILED FOR ONE OR MORE ASSETS!')
