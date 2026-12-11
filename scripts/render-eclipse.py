"""Render Second Contact and its two HLS renditions into a directory.

Usage: python3 scripts/render-eclipse.py OUTPUT_DIRECTORY
The artist tools are NumPy, Pillow and FFmpeg with libx264. The site build
serves the finished files in public/sample/eclipse and needs none of them.
"""
import argparse
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image

WIDTH, HEIGHT = 1280, 720
FPS, SECONDS, SEGMENT_SECONDS = 24, 8, 2
SUN_X, SUN_Y, RADIUS = 775, 278, 106


def frames():
    rng = np.random.default_rng(703)
    y, x = np.mgrid[:HEIGHT, :WIDTH].astype(np.float32)
    radius = np.hypot(x - SUN_X, y - SUN_Y)
    angle = np.arctan2(y - SUN_Y, x - SUN_X)
    distance = np.maximum(0, radius - RADIUS) / RADIUS

    def noise(columns, rows):
        samples = rng.integers(0, 256, (rows, columns), dtype=np.uint8)
        field = Image.fromarray(samples).resize((WIDTH, HEIGHT), Image.Resampling.BICUBIC)
        return np.asarray(field, dtype=np.float32) / 255

    fine = noise(400, 225)
    medium = noise(62, 35)
    # The sky uses its own 60-sample interval in the original fixed noise sequence.
    rng.integers(0, 256, (6, 10), dtype=np.uint8)
    clouds = noise(10, 125) * .6 + noise(30, 225) * .25 + fine * .15
    clouds *= np.maximum(0, (y - HEIGHT * .47) / HEIGHT) * 2.1

    warp = angle + .11 * np.sin(2 * angle + .6 * distance) + .07 * np.sin(6 * angle - .2 * distance)
    streamers = (.5 + .5 * np.cos(warp * 19 + np.sin(warp * 6) * 2.6)) ** 3
    strands = .5 + .5 * np.sin(warp * 52 + np.sin(warp * 14) * 1.3 + 1.8 * distance)
    rays = (.13 + .8 * streamers + .35 * strands) * np.exp(-distance / (.18 + .65 * streamers))
    rays *= .84 + .28 * medium
    rim = np.exp(-abs(radius - RADIUS) / 2.6) + .33 * np.exp(-abs(radius - RADIUS) / 12)
    halo = np.exp(-distance / 1.22)
    sky = np.empty((HEIGHT, WIDTH, 3), dtype=np.float32)
    palette = [(3, 35, 76, 175, 25), (8, 54, 115, 181, 20), (17, 67, 128, 158, 14)]
    for channel, (top, horizon, corona, edge, haze) in enumerate(palette):
        sky[:, :, channel] = (
            top + (horizon - top) * (y / HEIGHT) ** 2 + halo * corona * .24
            + rays * corona + rim * edge + clouds * haze
        )
    for sx, sy in rng.integers([3, 3], [WIDTH - 3, int(.65 * HEIGHT)], (155, 2)):
        brightness = rng.uniform(16, 72)
        sky[sy, sx] += brightness
        sky[sy - 1:sy + 2, sx - 1:sx + 2] += brightness * .15

    terrain = []
    columns = np.arange(WIDTH)
    for layer, (level, amplitude) in enumerate([(.77, .055), (.83, .081), (.92, .08)]):
        ridge = np.full(WIDTH, level * HEIGHT)
        for knots in (4, 9, 21, 49, 121, 300):
            profile = np.interp(columns, np.linspace(0, WIDTH - 1, knots), rng.uniform(-1, 1, knots))
            ridge += profile * (amplitude * HEIGHT * (4 / knots) ** .66)
        if layer == 2:
            ridge += 37 * np.sin(columns / WIDTH * 2.7 - .8)
        mask = np.clip(y - ridge[None, :], 0, 1)[:, :, None]
        color = np.array([14 - layer * 5, 24 - layer * 8, 34 - layer * 11], dtype=np.float32)
        terrain.append((mask, color + (medium[:, :, None] - .5) * (4 - layer)))

    grain = rng.uniform(-.6, .6, (HEIGHT, WIDTH)).astype(np.float32)[:, :, None]
    disk = np.clip(RADIUS - radius + .45, 0, 1)[:, :, None]
    texture = (fine + .75 * medium - .7) * 12
    surface = np.stack([255 + texture, 233 + texture, 181 + texture], axis=-1)
    sunlight = sky * (1 - disk) + surface * disk
    for number in range(FPS * SECONDS):
        fraction = number / (FPS * SECONDS - 1)
        dx = -23 + 49 * fraction
        dy = dx * .30
        moon_radius = np.hypot(x - (SUN_X + dx), y - (SUN_Y + dy))
        moon = np.clip(RADIUS * 1.018 - moon_radius + .5, 0, 1)[:, :, None]
        frame = sunlight * (1 - moon) + np.array([3, 7, 12], dtype=np.float32) * moon
        separation = np.hypot(dx, dy)
        if separation > .001:
            bead_x = SUN_X - dx / separation * RADIUS
            bead_y = SUN_Y - dy / separation * RADIUS
            brightness = min(separation / 4, 1) * np.exp(-separation / 10)
            bead = np.exp(-np.hypot(x - bead_x, y - bead_y) / 16) * brightness * 92
            frame += bead[:, :, None] * np.array([1, .9, .75], dtype=np.float32)
        for mask, color in terrain:
            frame = frame * (1 - mask) + mask * color
        yield (frame + grain).clip(0, 255).astype(np.uint8)


def render(output):
    video = output / 'eclipse.mp4'
    ffmpeg = ['ffmpeg', '-y', '-v', 'error']
    # The artwork uses sRGB; the YUV conversion uses the BT.601 matrix.
    color = 'setparams=range=limited:color_primaries=bt709:color_trc=iec61966-2-1:colorspace=smpte170m'
    key_interval = str(FPS * SEGMENT_SECONDS)
    command = [
        *ffmpeg, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{WIDTH}x{HEIGHT}',
        '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium',
        '-g', key_interval, '-keyint_min', key_interval, '-sc_threshold', '0',
        '-vf', f'scale=out_color_matrix=bt601:out_range=tv,{color}', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart', str(video),
    ]
    output.mkdir(parents=True, exist_ok=True)
    with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
        for frame in frames():
            encoder.stdin.write(frame.tobytes())
        encoder.stdin.close()
        if encoder.wait():
            raise subprocess.CalledProcessError(encoder.returncode, command)

    subprocess.run([
        *ffmpeg, '-i', str(video), '-frames:v', '1', '-q:v', '2', '-pix_fmt', 'yuvj420p',
        str(output / 'poster.jpg'),
    ], check=True)

    master = ['#EXTM3U', '#EXT-X-VERSION:6', '#EXT-X-INDEPENDENT-SEGMENTS']
    for width, height in [(WIDTH, HEIGHT), (640, 360)]:
        folder = output / f'{height}p'
        folder.mkdir(exist_ok=True)
        encode = ['-c:v', 'copy'] if height == HEIGHT else [
            '-vf', f'scale={width}:{height},{color}', '-c:v', 'libx264', '-crf', '20',
            '-g', key_interval, '-sc_threshold', '0', '-pix_fmt', 'yuv420p',
        ]
        subprocess.run([
            *ffmpeg, '-i', str(video), *encode, '-f', 'hls', '-hls_time', str(SEGMENT_SECONDS),
            '-hls_playlist_type', 'vod', '-hls_flags', 'independent_segments',
            '-hls_segment_filename', str(folder / 'part-%d.ts'), str(folder / 'index.m3u8'),
        ], check=True)
        sizes = [(folder / f'part-{i}.ts').stat().st_size for i in range(SECONDS // SEGMENT_SECONDS)]
        peak = max(sizes) * 8 // SEGMENT_SECONDS
        average = sum(sizes) * 8 // SECONDS
        master.extend([
            f'#EXT-X-STREAM-INF:BANDWIDTH={peak},AVERAGE-BANDWIDTH={average},'
            f'RESOLUTION={width}x{height},FRAME-RATE={FPS:.3f}',
            f'{height}p/index.m3u8',
        ])
    (output / 'master.m3u8').write_text('\n'.join(master) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output_directory', type=Path)
    render(parser.parse_args().output_directory)
