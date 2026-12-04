{
    'name': 'Bahmni Admission Deposit & Payment Gate',
    'version': '16.0.1.0.0',
    'summary': 'Admission advance deposit wallet, real-time inpatient deduction, exhaustion lock, and discharge reconciliation synced with OpenMRS',
    'category': 'Accounting/Sales',
    'author': 'Bahmni EMR Engineering',
    'depends': ['sale_management', 'account', 'bahmni_sale'],
    'data': [
        'security/ir.model.access.csv',
        'data/admission_deposit_shop.xml',
        'views/admission_deposit_views.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
    'license': 'LGPL-3',
}
