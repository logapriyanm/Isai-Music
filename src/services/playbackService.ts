import TrackPlayer, { Event } from 'react-native-track-player';

let wasPausedByDuck = false;

export async function playbackService(): Promise<void> {
  TrackPlayer.addEventListener(Event.RemotePlay, () => {
    TrackPlayer.play();
  });

  TrackPlayer.addEventListener(Event.RemotePause, () => {
    TrackPlayer.pause();
  });

  TrackPlayer.addEventListener(Event.RemoteStop, () => {
    TrackPlayer.stop();
  });

  TrackPlayer.addEventListener(Event.RemoteNext, () => {
    TrackPlayer.skipToNext();
  });

  TrackPlayer.addEventListener(Event.RemotePrevious, () => {
    TrackPlayer.skipToPrevious();
  });

  TrackPlayer.addEventListener(Event.RemoteSeek, event => {
    TrackPlayer.seekTo(event.position);
  });

  TrackPlayer.addEventListener(Event.RemoteDuck, async event => {
    if (event.permanent) {
      await TrackPlayer.pause();
      wasPausedByDuck = false;
      return;
    }

    if (event.paused) {
      await TrackPlayer.pause();
      wasPausedByDuck = true;
    } else if (wasPausedByDuck) {
      await TrackPlayer.play();
      wasPausedByDuck = false;
    }
  });
}

