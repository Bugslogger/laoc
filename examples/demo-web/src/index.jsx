import React from 'react';
import {createRoot} from 'react-dom/client';
import CallingLab from './view/calling-lab';
import LocalLab from './view/local-lab';
import './style/index.css';
createRoot(document.getElementById('root')).render(new URLSearchParams(location.search).get('mode')==='local'?<LocalLab/>:<CallingLab/>);
