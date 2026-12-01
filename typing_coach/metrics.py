"""Form metrics computed from MediaPipe hand landmarks.

All functions take plain NumPy arrays of shape (21, 3) so they can be unit
tested without a camera or MediaPipe.
"""

from __future__ import annotations

import numpy as np

WRIST = 0
INDEX_MCP = 5
MIDDLE_MCP = 9
PINKY_MCP = 17
FINGERTIPS = (4, 8, 12, 16, 20)


def angle_between(v1: np.ndarray, v2: np.ndarray) -> float:
    """Angle in degrees between two vectors (0 if either is degenerate)."""
    n1, n2 = np.linalg.norm(v1), np.linalg.norm(v2)
    if n1 < 1e-9 or n2 < 1e-9:
        return 0.0
    cos = np.clip(np.dot(v1, v2) / (n1 * n2), -1.0, 1.0)
    return float(np.degrees(np.arccos(cos)))


def wrist_angle(image_pts: np.ndarray) -> float:
    """Angle (degrees) between the wrist->index-MCP and wrist->pinky-MCP vectors.

    `image_pts` are 2D/3D points in *pixel* units (normalized coords scaled by
    frame width/height so the aspect ratio is correct). Only x, y are used.

    With an overhead camera, bending the wrist (extension/flexion) foreshortens
    the hand in the image, which widens this projected angle. The absolute
    value depends on camera placement and hand shape, so compare it against a
    per-user neutral baseline (see `FormTracker`).
    """
    p = image_pts[:, :2]
    return angle_between(p[INDEX_MCP] - p[WRIST], p[PINKY_MCP] - p[WRIST])


def finger_lift_mm(world_pts: np.ndarray) -> float:
    """Average signed fingertip height above the palm plane, in millimetres.

    `world_pts` are MediaPipe *world* landmarks (metres, hand-centred, z axis
    pointing away from the camera). The palm plane passes through the wrist,
    index MCP and pinky MCP. Its normal is oriented toward the camera, which
    for an overhead / front-facing camera is the back of the hand, so
    positive = fingertips raised, negative = fingertips curled down.
    """
    w = world_pts[WRIST]
    normal = np.cross(world_pts[INDEX_MCP] - w, world_pts[PINKY_MCP] - w)
    norm = np.linalg.norm(normal)
    if norm < 1e-9:
        return 0.0
    normal /= norm
    if normal[2] > 0:  # make it point toward the camera (-z)
        normal = -normal
    heights = (world_pts[list(FINGERTIPS)] - w) @ normal
    return float(np.mean(heights) * 1000.0)


def hand_center_x(image_pts: np.ndarray) -> float:
    """Horizontal position of the index/pinky MCP midpoint (for home-row drift later)."""
    return float((image_pts[INDEX_MCP, 0] + image_pts[PINKY_MCP, 0]) / 2.0)
