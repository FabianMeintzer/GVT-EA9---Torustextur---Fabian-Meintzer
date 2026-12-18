
/* Torus mit Bildtextur (Donut) oder prozeduraler Textur (Rettungsring) */


var app = (function () {

  var canvas, gl, prog;

  var models = [];

  var prozedural = false;

  var illumination = {
    ambientLight : [.5, .5, .5],
    light : [
      {isOn : true, position : [2., 4., 3.], color : [1., 1., 1.]}
    ]
  };

  var camera = {
    eye : [0, 2.2, 3.5],
    center : [0, 0, 0],
    up : [0, 1, 0],
    aspect : 1,
    zAngle : 0,
    distance : 3.5,
    fovy : 60 * Math.PI / 180,
    near : 0.5,
    far : 30,
    vMatrix : mat4.create(),
    pMatrix : mat4.create()
  };

  var START_ANGLE = camera.zAngle;
  var START_HEIGHT = camera.eye[1];

  var LIMITS = {
    heightMin : -3.5, heightMax : 5,
    deltaRotate : Math.PI / 36,
    deltaHeight : 0.2
  };

  function start() {
    try {
      init();
      render();
    } catch (error) {
      showFatal('Die Anwendung konnte nicht gestartet werden: ' + error.message);
      console.error(error);
    }
  }

  function init() {
    initWebGL();
    initShaderProgram();
    initUniforms();
    initModels();
    initPipeline();
    initEventHandler();
  }

  function initWebGL() {
    canvas = document.getElementById('canvas');
    gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) {
      throw new Error('WebGL wird nicht unterstützt.');
    }
  }

  function initShaderProgram() {
    var vs = initShader(gl.VERTEX_SHADER, 'vertexshader');
    var fs = initShader(gl.FRAGMENT_SHADER, 'fragmentshader');

    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPosition');
    gl.linkProgram(prog);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Shader-Programm: ' + gl.getProgramInfoLog(prog));
    }
    gl.useProgram(prog);
  }

  function initShader(shaderType, sourceTagId) {
    var shader = gl.createShader(shaderType);
    var source = document.getElementById(sourceTagId).text;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(sourceTagId + ': ' + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function initUniforms() {
    prog.pMatrixUniform = gl.getUniformLocation(prog, 'uPMatrix');
    prog.mvMatrixUniform = gl.getUniformLocation(prog, 'uMVMatrix');
    prog.nMatrixUniform = gl.getUniformLocation(prog, 'uNMatrix');
    prog.prozeduralUniform = gl.getUniformLocation(prog, 'uProzedural');

    // Texture.
    prog.textureUniform = gl.getUniformLocation(prog, 'uTexture');

    // Light.
    prog.ambientLightUniform = gl.getUniformLocation(prog, 'ambientLight');
    prog.lightUniform = [];
    for (var j = 0; j < illumination.light.length; j++) {
      var lightNb = 'light[' + j + ']';
      var l = {};
      l.isOn = gl.getUniformLocation(prog, lightNb + '.isOn');
      l.position = gl.getUniformLocation(prog, lightNb + '.position');
      l.color = gl.getUniformLocation(prog, lightNb + '.color');
      prog.lightUniform[j] = l;
    }

    // Material.
    prog.materialKaUniform = gl.getUniformLocation(prog, 'material.ka');
    prog.materialKdUniform = gl.getUniformLocation(prog, 'material.kd');
    prog.materialKsUniform = gl.getUniformLocation(prog, 'material.ks');
    prog.materialKeUniform = gl.getUniformLocation(prog, 'material.ke');
  }

  function createPhongMaterial(material) {
    material = material || {};
    material.ka = material.ka || [0.3, 0.3, 0.3];
    material.kd = material.kd || [0.6, 0.6, 0.6];
    material.ks = material.ks || [0.8, 0.8, 0.8];
    material.ke = material.ke || 10.;
    return material;
  }

  function initModels() {
    var mWhite = createPhongMaterial({ka : [.6, .6, .6], kd : [.8, .8, .8], ks : [.3, .3, .3], ke : 20.});

    createModel('torus', [0, 0, 0], [-Math.PI / 2, 0, 0], [2, 2, 2], mWhite, 'textures/donut.png');
  }

  function createModel(geometryname, translate, rotate, scale, material, textureFilename) {
    var model = {};
    model.material = material;
    initDataAndBuffers(model, geometryname);
    initTransformations(model, translate, rotate, scale);

    if (textureFilename) {
      initTexture(model, textureFilename);
    }

    models.push(model);
    return model;
  }

  function initTexture(model, filename) {
    var texture = gl.createTexture();
    model.texture = texture;
    texture.loaded = false;
    texture.image = new Image();
    texture.image.onload = function () {
      onloadTextureImage(texture);
    };
    texture.image.onerror = function () {
      showFatal('Die Textur ' + filename + ' konnte nicht geladen werden.');
    };
    texture.image.src = filename;
  }

  function onloadTextureImage(texture) {
    texture.loaded = true;

    // Use texture object.
    gl.bindTexture(gl.TEXTURE_2D, texture);

    // Assign image data.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texture.image);

    // Set texture parameter.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    // Gespiegelte Kacheln um den Ring, damit an der Bildkante keine Naht sichtbar ist.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    // Use mip-Mapping.
    gl.generateMipmap(gl.TEXTURE_2D);

    // Release texture object.
    gl.bindTexture(gl.TEXTURE_2D, null);

    render();
  }

  function initTransformations(model, translate, rotate, scale) {
    model.translate = translate;
    model.rotate = rotate;
    model.scale = scale;

    model.mMatrix = mat4.create();
    model.mvMatrix = mat4.create();
    model.nMatrix = mat3.create();
  }

  function initDataAndBuffers(model, geometryname) {
    window[geometryname]['createVertexData'].apply(model);

    model.vboPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboPos);
    gl.bufferData(gl.ARRAY_BUFFER, model.vertices, gl.STATIC_DRAW);
    prog.positionAttrib = gl.getAttribLocation(prog, 'aPosition');
    gl.enableVertexAttribArray(prog.positionAttrib);

    model.vboNormal = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboNormal);
    gl.bufferData(gl.ARRAY_BUFFER, model.normals, gl.STATIC_DRAW);
    prog.normalAttrib = gl.getAttribLocation(prog, 'aNormal');
    gl.enableVertexAttribArray(prog.normalAttrib);

    // Setup texture coordinate vertex buffer object.
    model.vboTextureCoord = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboTextureCoord);
    gl.bufferData(gl.ARRAY_BUFFER, model.textureCoord, gl.STATIC_DRAW);
    prog.textureCoordAttrib = gl.getAttribLocation(prog, 'aTextureCoord');
    gl.enableVertexAttribArray(prog.textureCoordAttrib);

    model.iboTris = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, model.iboTris);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.indicesTris, gl.STATIC_DRAW);
    model.iboTris.numberOfElements = model.indicesTris.length;

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
  }

  function initPipeline() {
    gl.clearColor(0.95, 0.95, 0.95, 1);

    gl.frontFace(gl.CCW);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    resizeCanvas();
  }

  function initEventHandler() {
    window.onkeydown = function (evt) {
      if (evt.ctrlKey || evt.altKey || evt.metaKey) {
        return;
      }
      var handled = true;

      switch (evt.key) {
        case 'ArrowLeft':
        case 'a':
        case 'A':
          drehen(-1);
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          drehen(1);
          break;
        case 'ArrowUp':
        case 'w':
        case 'W':
          hoehe(1);
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          hoehe(-1);
          break;
        case 't':
        case 'T':
          setProzedural(!prozedural);
          break;
        case 'r':
        case 'R':
          resetView();
          break;
        default:
          handled = false;
      }

      if (handled) {
        evt.preventDefault();
      }
    };

    var resize = function () {
      resizeCanvas();
      render();
    };
    window.addEventListener('resize', resize);
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(resize).observe(canvas);
    }
  }

  function setProzedural(an) {
    prozedural = an;
    render();
  }

  function drehen(dir) {
    camera.zAngle += dir * LIMITS.deltaRotate;
    render();
  }

  function hoehe(dir) {
    camera.eye[1] = clamp(camera.eye[1] + dir * LIMITS.deltaHeight,
      LIMITS.heightMin, LIMITS.heightMax);
    render();
  }

  function resetView() {
    camera.zAngle = START_ANGLE;
    camera.eye[1] = START_HEIGHT;
    render();
  }

  function calculateCameraOrbit() {
    var x = 0, z = 2;
    camera.eye[x] = camera.center[x] + camera.distance * Math.sin(camera.zAngle);
    camera.eye[z] = camera.center[z] + camera.distance * Math.cos(camera.zAngle);
  }

  function setProjection() {
    mat4.perspective(camera.pMatrix, camera.fovy, camera.aspect, camera.near, camera.far);
    gl.uniformMatrix4fv(prog.pMatrixUniform, false, camera.pMatrix);
  }

  function render() {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    setProjection();
    calculateCameraOrbit();
    mat4.lookAt(camera.vMatrix, camera.eye, camera.center, camera.up);

    gl.uniform1i(prog.prozeduralUniform, prozedural);

    // Set light uniforms.
    gl.uniform3fv(prog.ambientLightUniform, illumination.ambientLight);
    for (var j = 0; j < illumination.light.length; j++) {
      gl.uniform1i(prog.lightUniform[j].isOn, illumination.light[j].isOn);
      // Lichtposition in Kamera-Koordinaten transformieren.
      var lightPos = [].concat(illumination.light[j].position);
      lightPos.push(1.0);
      vec4.transformMat4(lightPos, lightPos, camera.vMatrix);
      lightPos.pop();
      gl.uniform3fv(prog.lightUniform[j].position, lightPos);
      gl.uniform3fv(prog.lightUniform[j].color, illumination.light[j].color);
    }

    for (var i = 0; i < models.length; i++) {
      // Für die Bildtextur muss das Bild geladen sein, die prozedurale Textur braucht es nicht.
      if (!prozedural && !models[i].texture.loaded) {
        continue;
      }

      updateTransformations(models[i]);

      gl.uniformMatrix4fv(prog.mvMatrixUniform, false, models[i].mvMatrix);
      gl.uniformMatrix3fv(prog.nMatrixUniform, false, models[i].nMatrix);

      // Material.
      gl.uniform3fv(prog.materialKaUniform, models[i].material.ka);
      gl.uniform3fv(prog.materialKdUniform, models[i].material.kd);
      gl.uniform3fv(prog.materialKsUniform, models[i].material.ks);
      gl.uniform1f(prog.materialKeUniform, models[i].material.ke);

      // Texture.
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, models[i].texture);
      gl.uniform1i(prog.textureUniform, 0);

      draw(models[i]);
    }

    updateControls();
  }

  function updateTransformations(model) {
    var mMatrix = model.mMatrix;
    var mvMatrix = model.mvMatrix;

    mat4.identity(mMatrix);
    mat4.identity(mvMatrix);

    mat4.translate(mMatrix, mMatrix, model.translate);
    mat4.rotateX(mMatrix, mMatrix, model.rotate[0]);
    mat4.rotateY(mMatrix, mMatrix, model.rotate[1]);
    mat4.rotateZ(mMatrix, mMatrix, model.rotate[2]);
    mat4.scale(mMatrix, mMatrix, model.scale);

    mat4.multiply(mvMatrix, camera.vMatrix, mMatrix);
    mat3.normalFromMat4(model.nMatrix, mvMatrix);
  }

  function draw(model) {
    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboPos);
    gl.vertexAttribPointer(prog.positionAttrib, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboNormal);
    gl.vertexAttribPointer(prog.normalAttrib, 3, gl.FLOAT, false, 0, 0);

    // Setup texture VBO.
    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboTextureCoord);
    gl.vertexAttribPointer(prog.textureCoordAttrib, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, model.iboTris);
    gl.drawElements(gl.TRIANGLES, model.iboTris.numberOfElements, gl.UNSIGNED_SHORT, 0);
  }

  function resizeCanvas() {
    var scale = Math.min(2, window.devicePixelRatio || 1);
    var width = Math.max(1, Math.round(canvas.clientWidth * scale));
    var height = Math.max(1, Math.round(canvas.clientHeight * scale));

    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    camera.aspect = canvas.width / canvas.height;
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function updateControls() {
    knopfSetzen('btnBild', !prozedural);
    knopfSetzen('btnProzedural', prozedural);
  }

  function knopfSetzen(id, an) {
    var knopf = document.getElementById(id);
    if (!knopf) return;
    knopf.style.background = an ? '#2b6cb0' : '#4a5568';
    knopf.style.color = an ? '#ffffff' : '#dbe4ee';
  }

  function showFatal(text) {
    var box = document.getElementById('webgl-error');
    if (!box) return;
    box.textContent = text;
    box.hidden = false;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }


  return {
    start : start,
    setProzedural : setProzedural,
    drehen : drehen,
    hoehe : hoehe,
    resetView : resetView
  };

}());
