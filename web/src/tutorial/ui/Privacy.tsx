interface Props {
  unsupported: boolean;
  onCamera: () => void;
  onKeys: () => void;
}
/** Before the first use of the camera. Nothing starts until a button is pressed. */
export function Privacy({ unsupported, onCamera, onKeys }: Props) {
  return (
    <div className="t-page narrow t-intro" data-testid="privacy">
      <h2>Learn to type with the right fingers</h2>
      <p>Two guide hands show you each key. You copy them, and the camera checks that you used the same finger.</p>
      <p className="t-promise">Video is processed on this device and is never uploaded or stored.</p>
      <p>The camera needs to look down at your keyboard and both hands.</p>
      {unsupported && <p className="t-note warn">This browser can’t use a camera.</p>}
      <div className="actions">
        {!unsupported && <button autoFocus onClick={onCamera}>Turn on the camera</button>}
        <button className={unsupported ? undefined : 'secondary'} onClick={onKeys}>Continue without it</button>
      </div>
    </div>
  );
}
