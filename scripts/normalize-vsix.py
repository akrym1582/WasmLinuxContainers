"""Make unsigned VSIX ZIP metadata deterministic without changing file contents."""

import os
import sys
import zipfile

path = sys.argv[1]
tmp_path = path + ".canonical"
try:
    with zipfile.ZipFile(path, "r") as source, zipfile.ZipFile(
        tmp_path, "x", compression=zipfile.ZIP_DEFLATED
    ) as output:
        names = source.namelist()
        if len(names) != len(set(names)):
            raise ValueError("Duplicate VSIX ZIP entries")
        for name in sorted(names):
            original = source.getinfo(name)
            item = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            item.create_system = original.create_system
            item.external_attr = original.external_attr
            item.compress_type = zipfile.ZIP_DEFLATED
            output.writestr(item, source.read(original), compresslevel=9)
    os.replace(tmp_path, path)
finally:
    if os.path.exists(tmp_path):
        os.unlink(tmp_path)
