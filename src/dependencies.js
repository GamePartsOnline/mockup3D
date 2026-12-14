import './style.css';
import './reference.css';
import './logo.css';
import './direct-edit.css';
import './sidebar-left.css';
import './animation-visible.css';
import './product-select.css';
import './rotation-modes.css';
import './frame-option.css';
import './compact-screen.css';
import './text-tool.css';
import './wrap-preview.css';
import './exports-sidebar.css';
import './interface-modes.css';
import './responsive.css';
import './dark-mode.css';
import './app-menu.css';
import './shop-2d.css';
import './business-card.css';
import './mobile-studio.css';
import './simple-panel.css';
import './admin-dashboard.css';
import './mobile-responsive-v2.css';
import './custom-dialogs.css';
import './custom-dropdowns.css';
import { CanvasTexture, CircleGeometry, Color, DirectionalLight, GridHelper, HemisphereLight, LinearToneMapping, MathUtils, Mesh, PCFSoftShadowMap, PerspectiveCamera, Raycaster, SRGBColorSpace, Scene, ShadowMaterial, Sprite, SpriteMaterial, Vector2, Vector3, WebGLRenderer } from 'three';
const THREE = { CanvasTexture, CircleGeometry, Color, DirectionalLight, GridHelper, HemisphereLight, LinearToneMapping, MathUtils, Mesh, PCFSoftShadowMap, PerspectiveCamera, Raycaster, SRGBColorSpace, Scene, ShadowMaterial, Sprite, SpriteMaterial, Vector2, Vector3, WebGLRenderer };
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { mousePadProduct } from './products/mousePad.js';
import { mug11ozProduct } from './products/mug11oz.js';
import { keychainRectProduct } from './products/keychainRect.js';
import { magnetSquareProduct } from './products/magnetSquare.js';
import { aluPlateA4Product } from './products/aluPlateA4.js';
import { keychainRoundProduct } from './products/keychainRound.js';
import { keychainHeartProduct } from './products/keychainHeart.js';
import { tshirt3DProduct } from './products/tshirt3D.js';
import { puzzleProduct } from './products/puzzle.js';
import { coasterProduct } from './products/coaster.js';
import { coasterRoundProduct } from './products/coasterRound.js';
import { pencilCaseProduct } from './products/pencilCase.js';
import { cushionProduct } from './products/cushion.js';
import { arcadeCabinetProduct } from './products/arcadeCabinet.js';
import { eventWristbandProduct } from './products/eventWristband.js';
import { capProduct } from './products/cap.js';
import { posterProduct } from './products/poster.js';
import { photoFrameProduct } from './products/photoFrame.js';
import { showcaseTableProduct } from './products/showcaseTable.js';

export const dependencies = {
  THREE,
  OrbitControls,
  ArrayBufferTarget,
  Muxer,
  mousePadProduct,
  mug11ozProduct,
  keychainRectProduct,
  magnetSquareProduct,
  aluPlateA4Product,
  keychainRoundProduct,
  keychainHeartProduct,
  tshirt3DProduct,
  capProduct,
  posterProduct,
  photoFrameProduct,
  showcaseTableProduct,
  puzzleProduct,
  coasterProduct,
  coasterRoundProduct,
  pencilCaseProduct,
  cushionProduct,
  arcadeCabinetProduct,
  eventWristbandProduct
};
