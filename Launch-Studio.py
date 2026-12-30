"""Run the private editor locally without configuring the hosted service."""
from pathlib import Path
import os
import secrets
import subprocess
import sys
import webbrowser
import threading

ROOT=Path(__file__).resolve().parent
if __name__=="__main__":
    try:
        import aiohttp,reportlab
    except ImportError:
        print("Installing the same dependencies as the multiplayer server...")
        subprocess.check_call([sys.executable,"-m","pip","install","-r",str(ROOT/"requirements.txt")])
    password=secrets.token_urlsafe(24)
    env=dict(os.environ,HOST="127.0.0.1",PORT="8080",TRUST_PROXY="0",STUDIO_PASSWORD=password,
             STUDIO_DATA_DIR=str(ROOT/"studio-data"))
    print("\nBet On It! Developer Studio — local workspace")
    print("Open: http://127.0.0.1:8080/studio")
    print("Private session password:",password)
    print("Leave this window open while using Studio. Press Ctrl+C to stop.\n",flush=True)
    threading.Timer(1.5,lambda:webbrowser.open("http://127.0.0.1:8080/studio")).start()
    subprocess.run([sys.executable,str(ROOT/"server/main.py")],cwd=ROOT,env=env,check=False)
