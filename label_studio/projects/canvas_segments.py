import math


def default_canvas_segments_config():
    return dict(enabled=False, units='percent', reference_width=3840, reference_height=2160,
                local_zoom=True, local_pan=True, remember_zoom=True,
                segments=[dict(id=str(i), name=f'Camera {i+1}', x=i%2*50, y=i//2*50,
                               width=50, height=50) for i in range(4)])


def validate_canvas_segments_config(value):
    if not isinstance(value, dict):
        raise ValueError('Expected an object')
    out = default_canvas_segments_config()
    for key in ('enabled', 'local_zoom', 'local_pan', 'remember_zoom'):
        flag = value.get(key, out[key])
        if type(flag) is not bool:
            raise ValueError(f'{key} must be boolean')
        out[key] = flag
    out['units'] = value.get('units', out['units'])
    if out['units'] not in ('pixels', 'percent'):
        raise ValueError('Invalid units')
    for key in ('reference_width', 'reference_height'):
        n = value.get(key, out[key])
        if type(n) is not int or not 1 <= n <= 100000:
            raise ValueError(f'Invalid {key}')
        out[key] = n
    w, h = (100, 100) if out['units'] == 'percent' else (out['reference_width'], out['reference_height'])
    rows = value.get('segments', out['segments'])
    if not isinstance(rows, list) or not 1 <= len(rows) <= 16:
        raise ValueError('Configure 1 to 16 segments')
    clean = []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('Invalid segment')
        for key in ('id', 'name'):
            if not isinstance(row.get(key), str) or not row[key].strip() or len(row[key]) > 64:
                raise ValueError(f'Invalid {key}')
        if any(s['id'] == row['id'] for s in clean):
            raise ValueError('Duplicate segment ID')
        for key in ('x', 'y', 'width', 'height'):
            n = row.get(key)
            if type(n) not in (int, float) or not -100000 <= n <= 100000 or not math.isfinite(n):
                raise ValueError(f'Invalid {key}')
            if out['units'] == 'pixels' and n != int(n):
                raise ValueError('Pixel coordinates must be integers')
        x, y, sw, sh = (row[k] for k in ('x', 'y', 'width', 'height'))
        if min(x,y) < 0 or min(sw,sh) <= 0 or x+sw > w+1e-8 or y+sh > h+1e-8:
            raise ValueError('Segment outside image')
        for s in clean:
            if min(x+sw,s['x']+s['width'])-max(x,s['x']) > 1e-8 and min(y+sh,s['y']+s['height'])-max(y,s['y']) > 1e-8:
                raise ValueError('Segments overlap')
        clean.append({k: row[k] for k in ('id','name','x','y','width','height')})
    out['segments'] = clean
    return out
