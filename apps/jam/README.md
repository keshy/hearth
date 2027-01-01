# Jam Room

Open the app from Hearth. Enable audio and choose grand piano, concert harp,
marimba, or acoustic drums. Play the screen or use the computer keys shown
on it. The MIDI button attaches a controller in browsers with Web MIDI
support.

To play together, create a room and share its invite or four-letter code with
people on the home network. Each player enables audio and chooses their own
instrument. The host sets the shared tempo. Each player can toggle the click
for their own headphones.

Record a take to capture the instruments played on your device and the notes
received from the room. The app uses the shared clock to render a stereo WAV.
The metronome is for monitoring. Takes are kept in this browser and can be
played or downloaded from Your takes. Each take can run up to five minutes.

The room sends note presses and releases over Hearth's WebSocket relay. Each
device plays locally from the same sampled instruments and buffers incoming
notes briefly to absorb jitter. Newer Hearth servers answer clock probes on
the socket. Older servers can use the host's clock. No microphone or streaming
audio service is required. See [sample credits](site/samples/CREDITS.md).
