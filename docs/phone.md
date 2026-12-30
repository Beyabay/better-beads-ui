# Open the board on your phone

> [!WARNING]
>
> **There is no login.** Anyone who can reach the port can read, change and
> delete your issues. Only do this on a network you trust, or over a VPN such as
> Tailscale.

1. Start the server so that other devices can reach it. This also restarts one
   that is running.

   ```sh
   bdui restart --host 0.0.0.0
   ```

2. Open `http://<address of your computer>:3000` on the phone.

The board shows one column at a time. Swipe to the next one, or pick it at the
bottom of the screen. Press Froggor to change the workspace.
