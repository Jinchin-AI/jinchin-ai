"""Жинчин AI: өгөгдөл бэлтгэх, загвар сургах, үнэлэх. Эхлэх цэг: python -m training.run"""
import sys


def utf8_output():
    """Windows дээр гаралтыг файл/pipe руу чиглүүлэхэд кирилл үсэг алдаа заахаас сэргийлнэ."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
