const demoVideo = document.querySelector('#demo-video');
const demoPlay = document.querySelector('#demo-play');

demoPlay.hidden = false;
demoVideo.controls = false;

demoPlay.addEventListener('click', async () => {
  demoVideo.controls = true;

  try {
    await demoVideo.play();
  } catch {
    // Keep the native play control available if autoplay or decoding fails.
  } finally {
    demoPlay.hidden = true;
    demoVideo.focus();
  }
});
