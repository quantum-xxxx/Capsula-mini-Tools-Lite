"""micro_ui: дисплей и кольцо отдельным процессом."""

from micro_ui.core import (
    CLOCK_MODES, MODE_LEASE_MS, MODES, PERSISTENT_MODES,
    TRANSIENT_MODES, UiCore)
from micro_ui.display import Display
from micro_ui.errors import UiError
from micro_ui.faces import (
    ALIASES, FACE_COLON, FACES, GLYPHS, MODE_FACES, WORDS, face_glyphs,
    face_masks, face_names, word_masks)
from micro_ui.ring import RingAnimator
from micro_ui.spectrum import Spectrum

__version__ = "0.4.2"

__all__ = [
    "ALIASES", "CLOCK_MODES", "FACES", "FACE_COLON", "GLYPHS",
    "MODES", "MODE_FACES", "MODE_LEASE_MS", "PERSISTENT_MODES",
    "TRANSIENT_MODES", "Display", "RingAnimator", "Spectrum",
    "UiCore", "UiError", "WORDS",
    "face_glyphs", "face_masks", "face_names", "word_masks", "__version__",
]
