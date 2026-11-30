from email import message_from_string
from email.header import decode_header, make_header

import config
from utils import alerter


def test_observation_mail_uses_its_own_recipient_and_verified_tls(monkeypatch):
    monkeypatch.setattr(config, 'ALERT_SMTP_HOST', 'smtp.example.com')
    monkeypatch.setattr(config, 'ALERT_SMTP_PORT', 465)
    monkeypatch.setattr(config, 'ALERT_SMTP_USER', 'sender@example.com')
    monkeypatch.setattr(config, 'ALERT_MAIL_TO', 'ops@example.com')
    monkeypatch.setattr(config, 'UP_OBSERVATION_MAIL_TO', 'review@example.com', raising=False)
    calls = []

    class FakeSMTP:
        def __init__(self, host, port, timeout, context):
            assert host == 'smtp.example.com'
            assert port == 465
            assert context.check_hostname

        def login(self, username, password):
            assert username == 'sender@example.com'

        def sendmail(self, sender, recipients, message):
            calls.append((sender, recipients, message_from_string(message)))

        def quit(self):
            pass

    monkeypatch.setattr(alerter.smtplib, 'SMTP_SSL', FakeSMTP)
    assert alerter.send_observation_mail('待审核', '有新的观测申请')
    sender, recipients, message = calls[0]
    assert sender == 'sender@example.com'
    assert recipients == ['review@example.com']
    assert str(make_header(decode_header(message['Subject']))) == '待审核'
    assert message.get_payload(decode=True).decode('utf-8') == '有新的观测申请'


def test_observation_mail_aborts_when_starttls_is_unavailable(monkeypatch):
    monkeypatch.setattr(config, 'ALERT_SMTP_HOST', 'smtp.example.com')
    monkeypatch.setattr(config, 'ALERT_SMTP_PORT', 587)
    monkeypatch.setattr(config, 'UP_OBSERVATION_MAIL_TO', 'review@example.com', raising=False)

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            pass

        def starttls(self, context):
            assert context.check_hostname
            raise alerter.smtplib.SMTPNotSupportedError('STARTTLS unavailable')

        def login(self, *args):
            raise AssertionError('login requires an encrypted connection')

        def sendmail(self, *args):
            raise AssertionError('mail requires an encrypted connection')

        def quit(self):
            pass

    monkeypatch.setattr(alerter.smtplib, 'SMTP', FakeSMTP)
    assert not alerter.send_observation_mail('待审核', '有新的观测申请')
